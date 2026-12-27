# OMLE Viewer

[![PyPI](https://img.shields.io/pypi/v/omle-viewer.svg)](https://pypi.org/project/omle-viewer/)
[![Tests](https://github.com/openmle/omle-viewer/actions/workflows/test.yml/badge.svg)](https://github.com/openmle/omle-viewer/actions/workflows/test.yml)

Fully client-side model inspection and debugging tool for [OMLE](https://github.com/openmle) models. Built on React 18, Vite, and [omle.js](https://github.com/openmle/omle.js).

No server required — drop a `.json` or `.omle` model file into the browser and explore.

## Try it without installing

**[Open the viewer &rarr;](https://openmle.github.io/playground/viewer.html)**

The same build, hosted. Nothing is uploaded: the page is self-contained and
[omle.js](https://github.com/openmle/omle.js) runs the model in your browser.
The [playground page](https://openmle.github.io/playground/) wraps it with a
short tour of what the viewer can do.

Note it tracks the released version, so a feature merged since the last release
will not be there yet — install from source for that.

## Installation

```bash
pip install omle-viewer
```

### Command line

```bash
omle-viewer model.json
omle-viewer model.omle
omle-viewer               # no file — opens on the drop target
```

Opens the model in your default browser. The file is optional: with no argument
the viewer opens empty, ready for a model to be dragged in or JSON pasted. Accepts `.json`, and `.omle` / `.pb` /
`.bin` for the protobuf binary encoding — both work out of the box, since
`omle` depends on `protobuf` directly. The viewer is written to a temporary
self-contained HTML file and opened with `webbrowser.open()` — nothing is
uploaded and no server runs.

### In a notebook

Importing the package registers a display hook, so models render inline when
returned from a cell:

```python
import omle
import omle_viewer

model = omle.load("model.omle")
model                        # renders the interactive DAG inline
```

Use `show()` for a non-default height, or for a handle you can update in place:

```python
from omle_viewer import show, show_in_browser

w = show(model, height=700)
w.update(updated_model)      # replaces the output without a new cell
show_in_browser(model)       # or open it in the browser instead
```

Works in JupyterLab, Jupyter Notebook, VS Code notebooks, and Google Colab with
no widget extensions required.

## Features

Use the sun or moon button in the sidebar to switch themes. The viewer starts
in light mode and remembers your choice across refreshes in the same browser
when local storage is available. Separate temporary HTML files opened by the
CLI may have independent preferences.

### Graph canvas
- **Search model** — click the magnifying glass or press `Ctrl+K` (`⌘K` on Mac). Search by name, type, operator, or composite path. For example, `node scaler` narrows results to matching nodes. Use ↑ and ↓ to navigate, Enter to open, or Esc to dismiss. Search shows the first 100 matches.
- **Zoom to selection** — select a node, input, or output and press `Z` or click ◎. Search results center the matching card automatically. Feature matches highlight the corresponding row in the input inspector. Tensors open in the inspector.
- **Maximize canvas** — click the expand icon next to search to hide the surrounding panels. Click again to restore them with their previous sizes.
- **Pan and zoom** — opening a model or composite and switching layout direction automatically fit the entire graph at up to 100% zoom. Scroll to zoom, drag the background or swipe to pan, and use **Fit to view** to restore the overview. Selecting an off-screen node in the outline brings it into view at the current zoom.
- **Drag nodes** — reposition individual nodes manually; layout resets when a new model is loaded.
- **Auto-layout** — Sugiyama-style layered layout (topological rank → barycenter sort → stacked columns).
- **Mini-map** — fixed overlay in the bottom-right corner with a viewport rectangle; click to navigate.
- **Hover** — Point at a node to highlight its card and direct connections while keeping the current selection.
- **Lineage highlighting** — select a node to trace its full upstream and downstream connections. Click empty canvas space or press `Esc` to clear the selection. In the light theme, unrelated branches use neutral colors so labels stay readable.
- **Collapse / expand nodes** — toggle the output-port list on any node to reduce visual clutter.
- **Composite drill-down** — click ⊕ on a composite node to enter its nested canvas; a breadcrumb trail lets you navigate back up. Shows inherited inputs, input aliases, internal nodes, output aliases, and published outputs.
- **Scope view** — toggle ⊞ to open a side panel that lists the names visible in the namespace after each execution step, grouped by the node that introduced them.

### Keyboard shortcuts

Press `?` to open the shortcut guide and `Esc` to close it. Hover over a control to see its shortcut. The guide and tooltips use ⌘ on Mac and Ctrl on Windows and Linux.

| Shortcut | Action |
| --- | --- |
| `Ctrl+K` or `⌘K` | Search the model |
| `Esc` | Dismiss search or clear the graph selection |
| `Z` | Zoom to the selected card |
| `F` | Fit the full graph to the canvas |
| `Shift+F` | Maximize the canvas or restore panels |
| `1` | Reset zoom to 100%, also available by clicking the zoom percentage |
| `+` / `-` | Zoom in or out |
| `Space` | Play or pause inference |
| `←` / `→` | Step backward or forward through inference |

Graph shortcuts pause while you edit text or use the JSON editor. Space activates a focused button. Click the graph to return keyboard control to the canvas.

### Node rendering
Input cards show up to five feature names. A **+N more** row counts the remaining features.
Select the input to see the full list in the inspector.

Each node card shows:
- Node name and body-type badge (`Tree`, `Ensemble`, `Linear`, `NeuralNet`, etc.)
- Operator-specific icon (🌳 tree/ensemble, 📐 linear, 🧠 neural net, 🎲 naïve Bayes, ⬡ clustering, ⊗ SVM, ☑ scorecard/ruleset, 📦 composite, ⚙ generic)
- Output port list with names and type labels
- Validation error (`!`) and warning (`⚠`) badges

### Edge rendering
- Cubic-bezier curves with arrowheads
- Value name shown on hover / when selected
- Hover tooltip: tensor name, dtype, shape, measure level, output role

### Model viewers

Double-click a model node on the graph or select it and choose **View model** in the inspector.
Each viewer shows the model type and key parameters above its visualization.

- **Decision trees and tree ensembles** — Select a tree in the list to inspect its splits.
  Larger trees open with three levels visible. Select a branch to expand it or use **Parent** to go back.
- **Linear models and support vector machines** — Inspect coefficients, intercepts, or kernel parameters.
- **Neural networks** — Select a layer to inspect its weights and biases.
- **Naive Bayes, clustering, and nearest neighbors** — Compare class statistics, cluster parameters,
  or training data distributions.
- **Anomaly detection and association rules** — Explore detector parameters and matching rules as described below.

Choose **Chart** in the model header to explore the available parameters. Press **Esc**
to return to the same view. Charts use the features as they enter the model, including
any scaling or encoding performed upstream.

| Model | What to explore |
| --- | --- |
| Linear model or linear SVM | Compare the 15 largest coefficients by magnitude, or sort by signed value. Choose a class for multiclass models. |
| Decision tree, ensemble or Isolation Forest | Count splits by feature, restrict the count to root splits, or count trees using each feature. These counts describe how often a feature appears. Predictive importance requires a separate analysis. |
| Neural network | Select a layer, then choose an output unit to see its 12 strongest incoming weights. |
| Association rules | Follow up to 12 connections from the filtered rules. Choose a metric to rank them when multiple scores are available. |
| Gaussian Naive Bayes | Select a feature to compare its fitted density across classes. |
| Clustering, nearest neighbors or kernel SVM | Choose two feature axes and inspect a center, training sample or support vector. Large plots sample up to 1,500 rows across the stored matrix. |

Run **Debug** with a viewer open to see that node's results. The output preview shows the first row
of a batch and up to four values per output. Anomaly detection and association rules have row selectors
for inspecting individual examples.

### Anomaly detection

The header shows the detection mode, threshold and which direction indicates more anomalous scores
when the model supplies them.

- **Isolation Forest** — Select a bar to inspect a tree. Expand a branch to follow its splits,
  return with **Parent**, or use **Full tree** to zoom and pan through the tree.
- **One-class SVM** — Inspect support vectors, dual coefficients and kernel settings, or the
  feature coefficients of a linear detector.
- **Local Outlier Factor** — Browse the reference samples and inspect the metric and neighbor count.
- **Elliptic Envelope** — Switch between the location vector, covariance and precision matrices.

Run **Debug** to see the captured outputs for a row. For an isolation forest, the bars switch
from node counts to adjusted path lengths and the tree highlights the row's path. This requires
a complete input row in the debug trace. Partial rows still show their captured outputs.

### Association rules

Each row shows the items required for a match (antecedent) and the items the rule suggests (consequent).
Search either side by item and sort by confidence, support, or lift when the model includes those scores.

Run **Debug** to highlight matching rules for a basket. **Matched only** filters the table.
The **New items** column excludes items already in the basket or suggested by an earlier rule.
Sorting the table keeps the original recommendation order. For batches, select a row from the complete
baskets captured in the debug trace.

### Inference playback
Click **Run** in the **Debug** tab to step through execution on the graph.
- A playback bar appears at the bottom of the canvas (⏮ ⏪ ▶/⏸ ⏩ ⏭).
- Progress track with per-node dot markers; warning dots are highlighted.
- The active node gets a blue glow; executed nodes get a green tint; pending nodes are dimmed.
- Input edges to the active node are colored blue; output edges green.
- A value card appears beside the active node showing its input and output values (up to 50 elements), shape, and any warnings or null-propagation events.
- The canvas auto-scrolls to keep the active node visible during playback.

### Detail views (right inspector)
Context-sensitive panel for the currently selected item:
- **Overview** — model metadata, imports and validation status. Expand the error or warning count to see every path and message.
- **Node** — body type, inputs/outputs, attributes, raw JSON
- **Tensor entry** — dense matrix view (table for 2-D, flat chips for 1-D/scalar), sparse CSR preview, raw JSON tab
- **Input** — tensor type, shape and a feature list with measure levels, descriptions, value policies and domains. Selecting a feature in the sidebar highlights its row here.
- **Output** — tensor type, shape, role and binding
- **Function** — parameters, result type, body expression
- **Verification** — select a case in the sidebar to inspect its tolerance, input tensors, and expected output tensors. Select a tensor name to see its values.

### Verification
When you open a model with verification cases, the viewer runs them automatically. The Inspector shows **Verification** under **Overview**, directly below **Validation**. Validation checks the model structure. Verification checks whether the JavaScript runtime (`omle.js`) reproduces the expected outputs for the supplied cases. A pass gives no estimate of predictive accuracy on new data.

Each case link shows its inference time. When there are multiple cases, the summary also shows the total. Select a case name to see its inputs, expected outputs, and tolerance. Timing covers only execution in the JavaScript runtime. A dash means inference could not start.

Passing cases omit output values in the summary. For a mismatch, expand the failed case to compare expected and actual values. Numeric values use the allowed error `atol + rtol × |expected|`. The viewer reports execution errors separately. Choose **Open in Debug** to load the case inputs, then **Run** to inspect the trace. The refresh button repeats all cases and updates the timings.

### Bottom panel tabs
- **Logs** — records model loads, validation issues, verification runs and Debug messages. Click a check summary, issue or failed case to open it in the Inspector. Verification compares JavaScript runtime outputs with the model’s expected outputs and reports inference time. Each re-run adds a summary. Models without verification cases skip this step, and live Inference edits stay out of the log.
- **Inference** — edit one record on the left and see predictions and class probabilities on the right. The first sample loads automatically when available.
- **Debug** — edit JSON, generate inputs, run a model manually, inspect output tensors, and replay execution.

**Inference** and **Debug** share a sample toolbar. Use the arrows to load and run another sample. **Reset** restores the selected sample or the initial inputs if the model has no samples. In Debug, Reset also clears the output and playback. Click **Run** to start a new trace.

### What-if analysis
In **Inference**, edit a field to compare the current prediction with the original sample. The toolbar counts modified fields. Hover over the undo button beside a highlighted field to see its original value, or click it to restore just that field. Numeric inputs also have a slider when the model specifies one finite interval.

The **Change** column shows numeric differences and flags changes in predicted classes or cluster IDs. Probability differences use percentage points (pp). For example, a change from 40% to 55% is +15 pp. The viewer compares each class with its original probability even when the ranking changes.

Selecting another sample starts a new comparison. If the initial inputs produce no prediction, the viewer shows the current prediction alone once the inputs are valid.

## Developing the viewer

```bash
npm install
npm run dev
```

Open `http://localhost:5173` and drop an OMLE `.json` model file onto the canvas.

### Building for production

```bash
npm run build     # outputs to dist/
npm run preview   # serve the production build locally
```

## Usage

1. **Load a model** — drag-and-drop a `.json` or `.omle` file onto the empty canvas, or use the file input.
2. **Explore the graph** — pan with drag, zoom with scroll. Click a node to inspect it in the right panel.
3. **Trace lineage** — click a node; its upstream and downstream subgraph highlights automatically.
4. **Enter a composite** — click ⊕ on a composite node to drill into its nested graph. Use the breadcrumb to navigate back.
5. **Run inference** — open **Inference** and edit a number or choose a category. Predictions update automatically without changing the graph. When a model provides no category list, string fields accept free text. For a variable-length basket, enter comma-separated items.
6. **Step through execution** — choose **Open in Debug** to copy the current values into the JSON editor, then click **Run**. Use the playback bar to inspect each node's inputs and outputs.

### Input JSON formats

The **Debug** editor supports scalars, arrays, and full `TensorData` objects. Use it for batches and higher-dimensional inputs.

```json
{ "x": 1.5, "y": -0.3 }
```
```json
{ "features": [1.5, -0.3, 0.8] }
```
```json
{ "X": [[1.5, -0.3, 0.8], [2.1, 0.4, -1.2]] }
```
```json
{ "X": { "dtype": "FLOAT64", "shape": [1, 3], "data": [1.5, -0.3, 0.8] } }
```

In a string input, `null` is a missing value, distinct from `""`:

```json
{ "embarked": ["S", null, ""] }
```

The viewer reads OMLE format 0.6 models, through `@openmle/omle` 0.6.x.

## Dependencies

| Package | Role |
|---|---|
| `react` + `react-dom` | UI framework |
| `vite` + `@vitejs/plugin-react` | Build tool and dev server |
| `@openmle/omle` | Model IR, validation, engine, and `.omle` binary decoding |

All rendering is pure SVG — no graph-layout or diagramming libraries.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and the checks a
change needs to pass, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community
expectations.

## License

Apache-2.0
