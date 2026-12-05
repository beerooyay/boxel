"""Read and extend uncompressed glTF animation tracks in the staged GLBs."""
import json
import struct

FLOAT, COUNTS = 5126, {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}


class Glb:
    def __init__(self, path):
        raw = path.read_bytes()
        size, = struct.unpack_from('<I', raw, 12)
        self.json = json.loads(raw[20:20 + size])
        at = 20 + size
        length, = struct.unpack_from('<I', raw, at)
        self.bin = bytearray(raw[at + 8:at + 8 + length])
        self.names = [n.get('name', '') for n in self.json['nodes']]

    def read(self, index):
        a = self.json['accessors'][index]
        fmt, top = {5126: ('f', 0), 5120: ('b', 127), 5121: ('B', 255), 5122: ('h', 32767), 5123: ('H', 65535)}[a['componentType']]
        assert top == 0 or a.get('normalized'), 'integer accessor'
        rows = [list(r) for r in self.raw(index, fmt, COUNTS[a['type']])]
        return rows if not top else [[max(-1., v/top) for v in r] for r in rows]

    def raw(self, index, fmt, n):
        a = self.json['accessors'][index]
        view = self.json['bufferViews'][a['bufferView']]
        size = struct.calcsize('<' + fmt)
        stride = view.get('byteStride', size * n)
        base = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        return [struct.unpack_from(f'<{n}{fmt}', self.bin, base + i * stride) for i in range(a['count'])]

    def add(self, rows, kind, minmax=False):
        while len(self.bin) % 4:
            self.bin.append(0)
        flat = [v for row in rows for v in row]
        self.json['bufferViews'].append({'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': 4 * len(flat)})
        self.bin += struct.pack(f'<{len(flat)}f', *flat)
        acc = {'bufferView': len(self.json['bufferViews']) - 1, 'componentType': FLOAT,
               'count': len(rows), 'type': kind}
        if minmax:
            acc['min'] = [min(r[i] for r in rows) for i in range(len(rows[0]))]
            acc['max'] = [max(r[i] for r in rows) for i in range(len(rows[0]))]
        self.json['accessors'].append(acc)
        return len(self.json['accessors']) - 1

    def write(self, path):
        while len(self.bin) % 4:
            self.bin.append(0)
        self.json['buffers'] = [{'byteLength': len(self.bin)}]
        chunk = json.dumps(self.json, separators=(',', ':')).encode()
        chunk += b' ' * (-len(chunk) % 4)
        path.write_bytes(struct.pack('<5I', 0x46546c67, 2, 28 + len(chunk) + len(self.bin), len(chunk), 0x4e4f534a)
                         + chunk + struct.pack('<2I', len(self.bin), 0x004e4942) + self.bin)
