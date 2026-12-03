"""Fit continuous rib-cage and shoulder influences across the original UV islands."""
import numpy as np
from scipy.ndimage import gaussian_filter, map_coordinates

from gltf import Glb
from bind_paint import restore_paint
from forequarter_skin import repair_forequarters
import rig


def diffuse(model, spacing, sigma):
    coords = ((model.rest - model.rest.min(0)) / spacing + 2).T
    bins = np.rint(coords).astype(int)
    shape = tuple(bins.max(1) + 3)
    labels = np.ravel_multi_index(bins, shape)

    def field(mass):
        grid = np.bincount(labels, weights=mass, minlength=np.prod(shape)).reshape(shape)
        return map_coordinates(gaussian_filter(grid, sigma), coords, order=1)

    density = np.maximum(field(np.ones(len(model.rest))), 1e-12)
    weights = np.empty((len(model.rest), len(rig.rest)))
    for j in range(len(rig.rest)):
        influence = (model.weights * (model.joints == j)).sum(1)
        weights[:, j] = field(influence) / density
    return weights


def blend_original(model, weights, mask):
    weights *= mask[:, None]
    np.add.at(weights, (np.arange(len(mask))[:, None], model.joints), model.weights * (1 - mask[:, None]))


def pack_influences(model, weights, cutoff):
    order = np.argsort(-weights, axis=1)[:, :5]
    top = np.take_along_axis(weights, order, axis=1)
    # Fade out competing influences before truncation to avoid a jump between UV islands.
    kept = top[:, :4] - cutoff * top[:, 4:]
    kept /= kept.sum(1, keepdims=True)
    model.joints = order[:, :4].astype("u1")
    model.weights = kept.astype("<f4")


def fit_surface(model, species):
    _, y, z = model.rest.T
    pelvis, head, elbow = [rig.rest[rig.indices[n]] for n in ("Pelvis", "Head", "LowerFore_L")]
    sigma = 2.8 if species == "Pandan" else 2.5
    weights = diffuse(model, .018, sigma)
    low, high = (-.19, -.015) if species == "Pandan" else (-.08, .03)
    mask = rig.smooth(elbow[1] + low, elbow[1] + high, y)
    mask *= rig.smooth(pelvis[2] - .30, pelvis[2] - .13, z)
    mask *= 1 - rig.smooth(head[2] - .06, head[2] + .07, z)
    blend_original(model, weights, mask)

    if species == "Pandan":
        # The ventral fur between his legs follows the rib cage even where the
        # folded limbs lie closer to the surface than the spine.
        axis = [rig.indices[n] for n in ("Pelvis", "Spine", "Chest", "Neck")]
        trunk = np.exp(-.5 * ((z[:, None] - rig.rest[axis, 2]) / .16) ** 2)
        trunk /= trunk.sum(1, keepdims=True)
        support = .90 * rig.smooth(-.20, -.005, z) * (1 - rig.smooth(.15, .36, z))
        support *= rig.smooth(-.23, -.15, y) * (1 - rig.smooth(-.02, .14, y))
        weights *= 1 - support[:, None]
        weights[:, axis] += support[:, None] * trunk

    pack_influences(model, weights, .70)
    shoulder = rig.rest[rig.indices["UpperFore_L"]]
    arm = np.linalg.norm(shoulder - elbow)
    weights = diffuse(model, .024, 3.2 if species == "Ajax" else 4.5)
    mask = rig.smooth(elbow[1] - .9 * arm, elbow[1] - .28 * arm, y)
    mask *= rig.smooth(elbow[2] - 1.9 * arm, elbow[2] - .8 * arm, z)
    mask *= 1 - rig.smooth(shoulder[2] + .6 * arm, shoulder[2] + 1.4 * arm, z)
    upper_neck = rig.smooth(shoulder[1] + .75 * arm, max(shoulder[1] + .9 * arm, head[1]), y)
    mask *= 1 - upper_neck * rig.smooth(shoulder[2], head[2], z)
    blend_original(model, weights, mask)
    pack_influences(model, weights, .98)


def smooth_surface(path, species):
    model = Glb(path)
    rig.bind(model)
    known_bind = restore_paint(model, species)
    if not known_bind:
        fit_surface(model, species)
    attrs = model.doc["meshes"][0]["primitives"][0]["attributes"]
    attrs["JOINTS_0"] = model.attr(model.joints, "VEC4", 5121, target=34962)
    attrs["WEIGHTS_0"] = model.attr(model.weights, "VEC4", 5126, target=34962)
    model.save(path)
    repair_forequarters(path, species=species, use_wrist_paint=known_bind)
