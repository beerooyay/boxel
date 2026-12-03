"""Read, sample and append tracks to the shared binary glTF asset."""
import json
import struct
import numpy as np
from scipy.spatial.transform import Rotation, Slerp

class Glb:
    def __init__(self, path, animation=None):
        with path.open('rb') as f:
            magic, version, size, size_json, kind = struct.unpack('<4sIIII', f.read(20))
            assert (magic, version, kind) == (b'glTF', 2, 0x4e4f534a)
            self.doc = json.loads(f.read(size_json))
            size_bin, kind = struct.unpack('<II', f.read(8))
            assert kind == 0x004e4942
            self.buf = bytearray(f.read(size_bin))
            assert f.tell() == size
        self.nodes = self.doc['nodes']
        self.parents = {child: parent for parent, node in enumerate(self.nodes)
                        for child in node.get('children', [])}
        mesh_node, = [n for n in self.nodes if 'mesh' in n]
        assert not any(key in mesh_node for key in ('matrix','rotation','translation','scale'))
        self.skin = self.doc['skins'][mesh_node['skin']]
        primitive, = self.doc['meshes'][mesh_node['mesh']]['primitives']
        attributes = primitive['attributes']
        self.rest = self.read(attributes['POSITION'])
        self.triangles = self.read(primitive['indices']).reshape(-1,3)
        self.joints = self.read(attributes['JOINTS_0'])
        self.weights = self.read(attributes['WEIGHTS_0'])
        self.bind_inverse = self.read(self.skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
        self.anim = next(a for a in self.doc["animations"] if a["name"] == animation) if animation else None

    def read(self, index):
        access = self.doc['accessors'][index]
        view = self.doc['bufferViews'][access['bufferView']]
        columns = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[access['type']]
        dtype = np.dtype({5120:'i1', 5121:'u1', 5122:'<i2', 5123:'<u2', 5125:'<u4', 5126:'<f4'}[access['componentType']])
        values = np.ndarray((access['count'], columns), dtype, buffer=self.buf,
                     offset=view.get('byteOffset',0)+access.get('byteOffset',0),
                     strides=(view.get('byteStride', columns*dtype.itemsize), dtype.itemsize))
        if access.get('normalized'):
            return np.maximum(-1., values.astype(np.float64)/np.iinfo(dtype).max)
        return values

    def pose(self, time):
        world = self.world_pose(time)
        return world, world[self.skin['joints']] @ self.bind_inverse

    def world_pose(self, time):
        translation = np.array([n.get('translation',[0.,0.,0.]) for n in self.nodes])
        quat = np.array([n.get('rotation',[0.,0.,0.,1.]) for n in self.nodes])
        for ch in self.anim['channels']:
            sampler = self.anim['samplers'][ch['sampler']]
            assert sampler.get('interpolation','LINEAR') == 'LINEAR'
            times = self.read(sampler['input']).ravel()
            values = self.read(sampler['output'])
            i = ch['target']['node']; path = ch['target']['path']
            if path == 'translation':
                translation[i] = [np.interp(time, times, col) for col in values.T]
            else:
                assert path == 'rotation'
                quat[i] = (Slerp(times, Rotation.from_quat(values))(np.clip(time,times[0],times[-1])).as_quat()
                           if len(times)>1 else values[0])
        world = np.tile(np.eye(4),(len(self.nodes),1,1))
        world[:,:3,:3] = Rotation.from_quat(quat).as_matrix()
        world[:,:3,3] = translation
        for i, node in enumerate(self.nodes):
            if i in self.parents:
                parent=self.parents[i]
                assert parent<i
                world[i]=world[parent]@world[i]
        return world
    def attr(self,arr,kind,component,normalized=False,target=0,bounds=False):
        self.buf.extend(bytes((-len(self.buf))%4)); start=len(self.buf)
        self.buf.extend(arr.tobytes())
        vs=self.doc['bufferViews']; acs=self.doc['accessors']
        v={'buffer':0,'byteOffset':start,'byteLength':len(self.buf)-start}
        if target:v['target']=target
        vs.append(v)
        a={'bufferView':len(vs)-1,'componentType':component,'count':len(arr),'type':kind}
        if normalized:a['normalized']=True
        if bounds:a.update(min=np.atleast_1d(arr.min(axis=0)).tolist(),max=np.atleast_1d(arr.max(axis=0)).tolist())
        acs.append(a); return len(acs)-1
    def save(self,path):
        self.doc['buffers'][0]['byteLength']=len(self.buf)
        self.buf.extend(bytes((-len(self.buf))%4))
        js=json.dumps(self.doc,separators=(',',':')).encode();js+=b' '*((-len(js))%4)
        with path.open('wb') as f:
            f.write(struct.pack('<IIIII',0x46546c67,2,28+len(js)+len(self.buf),len(js),0x4e4f534a))
            f.write(js);f.write(struct.pack('<II',len(self.buf),0x004E4942));f.write(self.buf)


def read(model, i, dimension, dtype):
    ac = model.doc['accessors'][i]
    view = model.doc['bufferViews'][ac['bufferView']]
    dt = np.dtype(dtype)
    return np.ndarray((ac['count'], dimension), dt, buffer=model.buf,
                      offset=ac.get('byteOffset',0)+view.get('byteOffset',0),
                      strides=(view.get('byteStride',dimension*dt.itemsize),dt.itemsize)).copy()


def clip(model,name,times,poses,bind_translations):
    clock=model.attr(times,'SCALAR',5126,bounds=True)
    tracks=[]
    samplers=[]
    for i, bind_location in enumerate(bind_translations):
        rotations=Rotation.concatenate([pose.local_rotation[i] for pose in poses]).as_quat()
        translations=np.stack([pose.translations[i] for pose in poses])
        for channel,array,base in [('translation',translations,bind_location),('rotation',rotations,[0.,0.,0.,1.])]:
            if np.max(abs(array-base))<1e-7:
                continue
            if channel=='rotation':
                for index in range(1,len(array)):
                    if np.dot(array[index],array[index-1])<0:
                        array[index]*=-1
            output=model.attr(array.astype(np.float32),f'VEC{array.shape[1]}',5126)
            tracks.append({'sampler':len(samplers),'target':{'node':i+1,'path':channel}})
            samplers.append({'input':clock,'output':output,'interpolation':'LINEAR'})
    model.doc['animations'].append({'name':name,'channels':tracks,'samplers':samplers})
