# Playable Tarnids

Open Field menu → Traveler → Play as. Aven is the starting animal. The picker lists the eight in birth order and recognizes saved choices under their old names. Reroll is available for the four procedural families and saves the new seed on this browser.

## What makes a family

Use the class codex as the anatomy reference and the Tarn art guidance as an authoring aid. Start with the environmental pressure, the organ that responds to it, the silhouette that makes that organ legible, and where the light originates. The playable generator runs locally. It uses no image-generation service.

| Family | Fixed silhouette in the prototype |
| --- | --- |
| Aven | Four layered plumes with independent sway and mint light |
| Bracken | Wolf-sized frame, tall ears, taupe guard hairs, pale chest and two arched tails with overlapping amber-lit scales |
| Basko | Broad shoulders, cream cheeks with dark eye patches, overlapping dorsal plates and one dark-tipped brush tail |
| Lirren | Pale coat, paired sweep and folded wrist-to-flank membranes |
| Sivik | Long ears and nine narrow, ember-lit filaments |
| Rime | Dense pale ruff, single brush and frosted paws |
| Orrum | Low, broad body with a six-tail stabilizing crown |
| Selka | Tucked feline waist, wolf-like legs, swept ears and eight trailing sections of blue-flecked horsehair sharing a common root |

Four and two are explicit codex counts for Aven and Bracken. Counts for unspecified fans and strands are prototype art choices.

Aven, Bracken, Basko and Selka use authored textured rigs, with paw probes and movement profiles from their source skeletons. Their original GLB keys are Rivergale, Bracken, Pandan and Ajax. Lirren, Sivik, Rime and Orrum use the procedural generator below in both player and roaming roles.

## Building a procedural individual

The inputs are a family ID and an unsigned 32-bit seed. The family specifies the body proportions, tail topology, coat treatment and organ placement. The seed varies girth, muzzle, ear and paw proportions, coat warmth, marking intensity and phase, fan spread, and the tint of luminous markings. Seed zero is the initial design for every family. Keep the seed sequence stable to reproduce saved individuals when extending the generator.

The template uses the CC0 Quaternius fox body and its existing animated skeleton. It reshapes the body in bind space and builds the fans, ruffs, claws and membranes procedurally. It uses vertex pigment, opaque fur locks and the existing hair-grain shader. The display and contact meshes share the pose. Grass and water sample a coarser tail envelope and skip cosmetic locks and claws.

Each family selects a torso, skull, allowed ear shapes and foot profile independently of the tail. These parts shape the same underlying skin. Shoulder, hip, head, ear and paw proportions have separate seeded ranges. The short cupped and folded-shell ears use a recessed bowl and a rolled rim. The iris and pupil follow the head. New anatomy draws from the seed after the original coat and fan traits.

For another member of an existing body type, add its family record to `demo/tarnids.js`. A genuinely new organ needs a geometry rule and appropriate joints. The current fan supports up to eleven independent distal joints on this skeleton. Creatures with different limb arrangements need a different rig template. The class abilities described in the codex need their own gameplay implementation.

## Social gestures

Use Talk (Y) or Wag (U) while playing, or tap either action in the field menu. Both are short visual gestures that layer over the current gait. The generated lower jaw has its own skin slot and the upper muzzle stays attached to the head. Each family has a syllable cadence, head lift, tail beat and wave delay. These are authored interpretations of the codex organs. Talk has no audio or dialogue.

The procedural variants share the fox base rig’s Idle, Walk, Gallop and Gallop_Jump clips. The tails, jaw and social motion are generated locally. Bracken’s weighted tips arch and drop, Sivik and Orrum fold forward, and Selka carries its body higher on its legs.

## Procedural shape and coat

Basko and Orrum use rounded cranial cross-sections joined to the animated neck boundary. Eyelids follow the generated skull surface. The crown tails curl around the haunches, while Aven’s plume shafts carry longitudinal coat coordinates and draw closer together as the animal swims. Only the grounded idle pose brings the lower forelegs back under the shoulders. The paw controls share that correction and sole height is preserved.

## Measured geometry

The procedural Aven prototype’s seed-zero groom uses 23,090 render triangles. Grass and water use a separate, simpler contact surface. Each animal uses one indexed draw per render pass.
