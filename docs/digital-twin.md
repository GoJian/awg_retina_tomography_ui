# Retina digital twin — molecular layer (experimental)

> Branch `digital-twin` only. Not deployed from `main`.

OcuLayer shows *where* each ocular coat is. The digital-twin layer adds *what
it is doing*: gene- and molecule-level measurements are joined to the
segmented compartments, painted onto the meshes, and turned into functional
predictions.

## How the join works

The segmentation manifest already names each mesh with `seg_mesh_label`
(Retina, RPE, Choroid, Sclera, Vitreous). A second table — the **molecular
manifest** — uses the same key:

| column | meaning |
|---|---|
| `seg_mesh_label` | joins to the segmentation layer (matched by word: `retina_inner` → retina; RPE is tested before retina) |
| `gene` | gene symbol (mouse) |
| `cell_type` | the cell population the signal is attributed to |
| `log2fc` | RNA-seq log2 fold change (e.g. flight vs ground) |
| `padj` | adjusted p-value |
| `meth_delta_beta` | DNA-methylation Δβ at the gene's promoter |
| `source` | provenance; any row containing *illustrative / synthetic / demo* flags the table as not measured |

`twin/F10_molecular_demo.csv` is the bundled example. **Its values are
illustrative, not measured**; the marker genes per compartment are canonical
(e.g. *Rho*/*Gnat1* in photoreceptors, *Rpe65*/*Lrat* in RPE, *Plvap*/*Kdr* in
choroidal endothelium, *Col1a1*/*Mmp2* in sclera). Load a real table with
`?twin=<url-to-csv>`.

## What the panel does

- **Colour layers by data** — each loaded layer is recoloured on a diverging
  scale by the chosen gene's log2FC (RNA-seq), promoter Δβ (DNA meth.), or a
  pathway score. Unmeasured compartments go dark grey. Off restores colours.
- **Pathways** (`core/twin.js` → `PATHWAYS`) — signed mean log2FC over member
  genes: phototransduction, visual cycle, oxidative-stress response, glial
  reactivity, vascular remodelling/permeability, scleral ECM turnover.
- **Predicted function** — compartment × pathway scores above a threshold,
  phrased as a functional consequence, with **DNA–RNA concordance** (share of
  member genes whose promoter methylation moves opposite to expression) as
  supporting evidence.

## Code

- `core/twin.js` — DOM-free join, scoring, predictions and colour ramp (tested
  in `test/core/twin.test.js`).
- `app/ui/twin-panel.js` — the MOLECULAR rail section; recolours meshes through
  `applyColor` without touching each layer's own colour.

## Roadmap

1. Replace the demo table with GeneLab/OSDR retina RNA-seq and methylation.
2. Spatial transcriptomics → per-vertex colouring instead of per-compartment.
3. Couple predictions to morphometry: per-layer thickness from the µCT meshes
   as the observable the molecular state should predict (SANS: choroidal
   thickening, globe flattening).
4. Flight vs ground twins side by side with the existing overlay/offset tools.

## Display names for the published dataset

The Hugging Face manifest carries placeholder names. On this branch the viewer
shows corrected ones (`LABEL_OVERRIDES` in `data-loader.js`); ids, mesh paths
and colours are unchanged, and `?labels=original` shows the manifest's names.

| Manifest | Shown as | Basis |
|---|---|---|
| Sample 1 | F10 mouse eye · whole scan | the same F10 µCT scan as the ocular layers (4.5 µm voxels, 3.4 mm field), segmented separately |
| Primary Structure | Whole eye (all tissue) | everything segmented: the bright shell plus the thin folded sheets around it, out to ~1.5 mm radius |
| Example Feature | Bright shell (lens?) | matches the bright ring of the CT slices to a few voxels (0.79–0.92 mm radius, ~100 µm rim, uniform core) |
| F10 ocular layers | F10 mouse eye · ocular layers | |

**Why "lens?"** An earlier version called the shell the globe wall (sclera).
Measured against the CT slices it is ~1.85 mm across with nothing inside it,
while an adult mouse globe is ~3.3 mm and its lens ~2 mm, and the folded
sheets around it reach the globe's radius. That points to the lens surface
(a bright, stain-penetrated cortex around an unstained core) with the retina
and wall collapsed around it. It is unconfirmed — sample preparation (stain,
age) or Kush can settle it. If it is the lens, the F10 coats, which were
banded inward and outward from this ring, describe the lens boundary rather
than the retina–sclera wall; their MODELED badges already flag that the scan
has no contrast for them.

## Dataset source

This branch loads its manifest from
[GoJian/awg_retina_tomography_ui](https://huggingface.co/datasets/GoJian/awg_retina_tomography_ui)
(`manifest.csv`), a mirror of
[kush1434/awg_retina_tomography_ui](https://huggingface.co/datasets/kush1434/awg_retina_tomography_ui)
(MIT) with every link pointed at the mirror. The folder layout is identical, so
`deriveOptimizedURL` still finds the shipped `optimized/` meshes. `main`
still reads Kush's repo; `?dataset=<url>` overrides either.

## Segmented vs modeled layers

Each layer carries a provenance badge, from the manifest's `provenance`
column (or, failing that, guessed from its notes):

| Layer | Provenance | Basis |
|---|---|---|
| Whole eye (all tissue), Bright shell (lens?) | SEGMENTED | segmentation of the CT volume |
| Sclera, Vitreous (F10) | SEGMENTED | edge-detected from real CT contrast |
| Retina, RPE, Choroid (F10) | MODELED | radial bands set by mouse thickness priors; the scan has no contrast for them (RPE is sub-resolution) |

Modeled layers get a dashed amber badge and a hatched swatch. The left pane is
labelled "Reference anatomy": its models are textbook eyes for orientation,
not this sample. Molecular values remain ILLUSTRATIVE (see above).

## Physical scale (mm)

By default the layers pane draws every calibrated sample in real millimetres,
all sharing one origin, so samples of the same scan overlay where they are.
**Fit view** (VIEW → Scale, or `?scale=fit`) restores the old behaviour:
each sample scaled on its own to fill the view, not to scale. A scale bar in
the pane's lower left gives the length at the orbit target's depth.

Calibration comes from the manifest columns `mm_per_unit` (size of one mesh
unit in mm) and `axes` (which file axis becomes world x, y, z: `xyz` as is,
`zyx` swaps x and z). The published samples have built-in values
(`CALIBRATIONS` in `data-loader.js`):

| Sample | mm per unit | axes | Basis |
|---|---|---|---|
| Sample 1 | 0.00449994 | xyz | voxel units; Image Pixel Size 4.49994 µm in `F10__IR_rec_Sag_Tra.log` |
| F10 ocular layers | 1 | zyx | mm, built from a [z, y, x]-indexed volume; swapping back puts its centre within ~5 voxels of Sample 1's |

A sample without calibration (e.g. an import with no columns) is fitted on its
own and the scale bar says so. The reference anatomy model is not to scale.
