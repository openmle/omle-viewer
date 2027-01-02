# OMLE Viewer

[![PyPI](https://img.shields.io/pypi/v/omle-viewer.svg)](https://pypi.org/project/omle-viewer/)
[![npm](https://img.shields.io/npm/v/@openmle/omle.svg?label=npm%20%40openmle%2Fomle)](https://www.npmjs.com/package/@openmle/omle)
[![Tests](https://github.com/openmle/omle-viewer/actions/workflows/test.yml/badge.svg)](https://github.com/openmle/omle-viewer/actions/workflows/test.yml)

Fully client-side model inspection and debugging tool for [OMLE](https://github.com/openmle) models. Built on React 18, Vite, and [omle.js](omle.js/).

No server required — drop a `.json` or `.omle` model file into the browser and explore.

This repository also holds **[omle.js](omle.js/)**, the TypeScript library that
loads, validates and runs OMLE models in the browser or Node.js, and that the
viewer is built on. It is published to npm on its own, as
[`@openmle/omle`](https://www.npmjs.com/package/@openmle/omle):

```bash
npm install @openmle/omle
```

See [its README](omle.js/README.md) for the API.

## Try it without installing

**[Open the viewer &rarr;](https://openmle.github.io/playground/viewer.html)**

The same build, hosted. Nothing is uploaded: the page is self-contained and
[omle.js](omle.js/) runs the model in your browser.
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
omle-viewer               # open the welcome page
```

Opens the model in your default browser. Without a file argument you can
browse example models, open a local file, paste JSON or load a URL. Accepts `.json`, and `.omle` / `.pb` /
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

Use the sun or moon button in the toolbar to switch themes. The viewer starts
in light mode and remembers your choice across refreshes in the same browser
when local storage is available. Separate temporary HTML files opened by the
CLI may have independent preferences.

### Graph canvas
- **Switch or close a model** — use the folder icon beside the filename or press `Ctrl+O` (`⌘O` on Mac) to open another `.omle` or `.json` file. Click **×** beside the name to close the model and return to the welcome screen. Both controls are also available on narrow screens and in maximized mode.
- **Search model** — click the magnifying glass or press `Ctrl+K` (`⌘K` on Mac). Search by name, type, operator, or composite path. For example, `node scaler` narrows results to matching nodes. Use ↑ and ↓ to navigate, Enter to open, or Esc to dismiss. Search shows the first 100 matches.
- **Zoom to selection** — select a node, input, or output and press `Z` or click ◎. Search results center the matching card automatically. Feature matches highlight the corresponding row in the input inspector. Tensors open in the inspector.
- **Panel visibility** — use the two layout icons between search and maximize to toggle the bottom panel and right Inspector independently. A blue section marks a visible panel. The browser remembers panel visibility, sizes and the active bottom tab when local storage is available. On narrow screens, use **Bottom** and **Inspector** above the graph.
- **Maximize canvas** — click the expand icon to temporarily hide the surrounding panels. Click again to return to your chosen layout.
- **Pan and zoom** — opening a model or composite and switching layout direction automatically fit the entire graph at up to 100% zoom. Scroll to zoom, drag the background or swipe to pan, and use **Fit to view** to restore the overview. Selecting an off-screen node in **Inspector → Pipeline** brings it into view at the current zoom.
- **Move a node** — drag a node with the left mouse button to reposition it. Its connections follow. If a branch is focused, choose **Reset focus** first.
- **Zoom detail** — below 30%, cards emphasize operator icons and types. At 30–70%, cards show names and types. At 70% and above, cards show full details. Hover or select a card to reveal its details at any zoom.
- **Focus** — right-click a node or select it and click **•••** on the canvas toolbar. Choose **Upstream dependencies**, **Downstream dependencies** or **Connected pipeline** to see all paths through that node. **Reset focus** or `Esc` restores the graph. Selecting a node outside the focused paths also restores the full graph.
- **Drag nodes** — reposition individual nodes manually; layout resets when a new model is loaded.
- **Auto-layout** — Sugiyama-style layered layout (topological rank → barycenter sort → stacked columns).
- **Mini-map** — fixed overlay in the bottom-right corner with a viewport rectangle; click to navigate.
- **Hover** — Point at a node to highlight its card and direct connections while keeping the current selection.
- **Lineage highlighting** — select a node to trace its full upstream and downstream connections. Click empty canvas space or press `Esc` to clear the selection. In the light theme, unrelated branches use neutral colors so labels stay readable.
- **Collapse / expand nodes** — toggle the output-port list on any node to reduce visual clutter.
- **Composite drill-down** — double-click a composite node or click **View** to see its nested graph, including inherited inputs, aliases, internal nodes and published outputs. Both work during playback. Use the breadcrumbs to navigate back.
- **Feature lineage** — select an input and click the branching icon on the canvas toolbar. **From input** follows that feature through preprocessing and highlights the relevant graph edges. **From model** traces a model input slot back to its sources. Click a stage to inspect it, including inside a composite. Press `Esc` to close the panel.
- **Scope view** — toggle ⊞ to open a side panel that lists the names visible in the namespace after each execution step, grouped by the node that introduced them.

### Keyboard shortcuts

Press `?` to open the shortcut guide and `Esc` to close it. Hover over a control to see its shortcut. The guide and tooltips use ⌘ on Mac and Ctrl on Windows and Linux.

| Shortcut | Action |
| --- | --- |
| `Ctrl+O` or `⌘O` | Open a model file |
| `Ctrl+K` or `⌘K` | Search the model |
| `Esc` | Dismiss search or clear the graph selection |
| `Z` | Zoom to the selected card |
| `F` | Fit the full graph to the canvas |
| `Shift+B` | Toggle the bottom panel on desktop |
| `Shift+I` | Toggle the right inspector on desktop |
| `Shift+F` | Maximize the canvas or restore panels |
| `1` | Reset zoom to 100%, also available by clicking the zoom percentage |
| `+` / `-` | Zoom in or out |
| `Space` | Play or pause inference |
| `R` | Toggle step results during playback with the inspector hidden on desktop or in maximized mode |
| `←` / `→` | Step backward or forward through inference |
| `↑` | Step out of a composite to its parent graph |

Graph shortcuts pause while you edit text or use the JSON editor. Space activates a focused button. Click the graph to return keyboard control to the canvas.

### Node rendering
Input cards show up to five feature names. A **+N more** row counts the remaining features.
Select the input to preview its first 10 features in the Inspector. **Show all** reveals the entire list and **Show less** restores the preview.

Cards with a dedicated viewer have a **View** button with an eye icon. Click it or focus it and press
**Enter** or **Space**. Select any node to inspect its inputs, outputs and attributes. For composite nodes,
**View** opens the nested graph. You can also choose **View graph** in the inspector.

Each node card shows the following details.
- Node name and body-type badge (`Tree`, `Ensemble`, `Linear`, `NeuralNet`, etc.)
- Operator-specific icon (🌳 tree/ensemble, 📐 linear, 🧠 neural net, 🎲 naïve Bayes, ⬡ clustering, ⊗ SVM, ☑ scorecard/ruleset, 📦 composite, ⚙ generic)
- Output port list with names and type labels
- Validation error (`!`) and warning (`⚠`) badges

### Edge rendering
- Cubic-bezier curves with arrowheads
- Value name shown on hover / when selected
- Hover tooltip: tensor name, dtype, shape, measure level, output role

### Feature lineage

Slot numbers start at zero and ranges include both endpoints. In the Spark Adult random forest example, `education` becomes one-hot slots 8–23 and enters the forest at slots 15–30. You can also start a reverse trace by clicking the feature name on a tree split or in a linear or linear SVM coefficient table.

Lineage describes how inputs are assembled. A feature reaching a model does not establish its influence on a prediction. The panel marks possible dependencies when it cannot determine the exact slot mapping.

The viewer indexes up to 500,000 slots across inputs and node outputs, including composite boundaries.

### Transformation viewers

Look for the **View** badge on graph nodes. Double-click a supported node or select it and choose **View transformation** in the inspector.

- **StandardScaler, RobustScaler, MaxAbsScaler and MinMaxScaler** — Compare fitted parameters across features,
  check the scaling formula and sort by output magnitude during debugging.
- **Bucketizer and Discretizer** — Choose a feature to inspect its intervals and mapped values.
  Debug highlights the first matching interval for the selected row and shows the recorded output.
- **QuantileTransformer** — Select a feature to plot fitted values against percentiles. Debug marks
  the input on the curve and explains interpolation, ties and the conversion to a normal distribution.
- **CountVectorizer** — Search the vocabulary by term or index. Debug maps tokens to their columns,
  identifies ignored words and shows how repeated tokens contribute to counts or binary indicators.
- **TfIdfTransformer** — Compare inverse document frequency (IDF) weights and sort by magnitude.
  Debug shows the incoming term frequency multiplied by its IDF weight. Use **Nonzero outputs only**
  to focus on terms that contributed to the selected row.
- **OrdinalEncoder and OneHotEncoder** — Search categories, inspect their encoded values or output slots, and filter to matches for the selected row.
- **Concat** — Each input card shows how many slots it contributes. Select a card to see its mapping from input columns to output slots. Select it again to show all inputs.
- **TakeSlots** — Select an output slot to trace it back to its input feature. Use **Discarded only** to see which features a selection removed.
- **Derive** — Explore the formula and expand or collapse branches of its expression tree.
- **PolynomialFeatures** — Choose a degree or click an input to find every term that uses it. Debug shows the factors and recorded product.
- **Imputer** — Match each input feature to its output field name when available. Search by either name, inspect fill values and filter to entries replaced during inference.
- **Cast** — Compare declared types and full-precision values before and after conversion.
- **MapValues** — Search the lookup table and see which key, default, or missing-value rule applied.
- **Linear projections, PCA and TruncatedSVD** — Select a component and chart its feature weights or calculated contributions.
  Spark and scikit-learn PCA pipelines can export the projection as an OMLE `Linear` node without a prediction task.
- **Normalizer** — See how each feature contributes to the row norm and compare the normalized values.
- **PowerTransformer, NormContinuous and SplineTransformer** — Plot the fitted transformation or basis curves and locate the selected input.
- **LabelEncoder, TargetEncoder, LabelBinarizer and MultiLabelBinarizer** — Trace categories to fitted values or indicator columns.
- **MissingIndicator and KNNImputer** — Identify missing features and inspect neighbor distances and weights for an imputed value.
- **FastICA, FactorAnalysis, KernelPCA and SparsePCA** — Explore component weights, loadings or kernel similarities.
- **NMF and LatentDirichletAllocation** — Inspect fitted components and topic weights alongside the output for each row.
- **Tokenizer, RegexTokenizer, NGram and StopWordsRemover** — Inspect tokenization settings, token sequences, n-gram windows and removed words.
- **FeatureHasher and HashingVectorizer** — Trace keys to buckets and see which keys collide.
- **Word2Vec** — Select an embedding dimension to compare word contributions with the pooled output.
- **WeightedSum, WeightedAverage and WeightedMedian** — Compare input weights, contributions and cumulative weights.
- **MajorityVote, WeightedMajorityVote, SAMMEVote and SoftVote** — Inspect vote totals or contributions to each class.

For simple comparisons such as `Binarizer` and `NormDiscrete`, see **Explanation** in the inspector during debugging.

Run **Debug** to see recorded inputs and outputs. If the trace includes multiple rows, use the row selector to switch between them.
The **Capture** setting in Debug controls how many values are recorded per tensor. A dash (—) marks unavailable values.
The viewer labels partial tensors with the number of captured values. Use **show more** to page through captured values, or increase **Capture** and run again for a longer trace.
The expression tree and projection viewer label results computed from recorded inputs as **Calculated**.
When the model omits the polynomial powers matrix, the viewer generates a preview of up to 10,000 terms through degree 64.

### Model viewers

Double-click a model node on the graph or select it and choose **View model** in the inspector.
Each viewer shows the model type and key parameters above its visualization.

- **Decision trees and tree ensembles** — Search by tree number or root split, sort by size,
  and select a tree to inspect its splits. Debug highlights the path through the selected leaf.
  Larger trees open with three levels visible. Select a branch to expand it or use **Parent** to go back.
- **Linear models and linear SVMs** — Search features and sort by coefficient magnitude.
  When a linear trace is available, select a class to see each input's contribution to its raw score.
- **Kernel SVMs** — Inspect the kernel formula, support vectors, dual coefficients, and intercepts.
- **Neural networks** — Select a layer and switch between **Heatmap** and **Values**.
  Each row shows one output unit and its bias, when present. Page through larger layers in either direction.
- **Naive Bayes, clustering, and nearest neighbors** — Search by feature to compare class parameters,
  cluster centers, or training statistics. Gaussian mixtures also show mixture weights and per-feature variances.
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

### Debug explanations

Select a node during a debug run and open **Inspector → Execution → Explanation**.
Each line pairs a calculation or mapping with the recorded output on the right.
For example, a scaler shows the input, mean and scale for each feature. A classifier
shows how it selects a label from the probabilities. Expand **Calculated details** where
available to inspect individual terms, neighbors or network layers.

The inspector and the maximized canvas use the same explanation layout. Long lists
preview five entries. Use **Show all** to expand them and **Show fewer** to collapse them.
For linear models and linear SVMs, each feature shows its input multiplied by its coefficient.
Select a class to compare contributions or Naive Bayes log likelihoods. Expand a tree
to follow the recorded input through the splits. For clustering, the selected cluster
comes from the recorded output.

Use the row selector to inspect a batch. The viewer reconstructs intermediate calculations
from model parameters and captured inputs. It marks partial traces and unavailable values.
When an operator has no known calculation, the panel identifies it and keeps the recorded result.

### Anomaly detection

The header shows the detection mode, threshold and which direction indicates more anomalous scores
when the model supplies them.

- **Isolation Forest** — Select a bar to inspect a tree. Expand a branch to follow its splits,
  return with **Parent**, or use **Full tree** to zoom and pan through the tree.
- **One-class SVM** — Inspect support vectors, dual coefficients and kernel settings, or the
  feature coefficients of a linear detector.
- **Local Outlier Factor** — Browse the reference samples and inspect the metric and neighbor count.
- **Elliptic Envelope** — Switch between the location vector, covariance and precision matrices.

Run **Debug** and select the Isolation Forest node. In the inspector's **Execution** tab, expand a tree
to follow the row's feature values, split thresholds and branch choices down to the leaf.
Sort by shortest path to find the trees that isolated this row most quickly.
Use **View tree** to open the highlighted path in the diagram. The inspector and diagram share the selected tree and row.

In **Explanation**, the calculations show how the mean adjusted path leads to the anomaly score,
decision value and prediction. Expand **Mean adjusted path** to see the total adjusted length
divided by the tree count and the reference length calculated from `max_samples`. Each tree
shows its split count and leaf adjustment. If the trace lacks a complete numeric input row, the viewer
shows the recorded outputs and skips the path calculation.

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
- The Debug output pane and **Copy output** follow the highlighted step, including steps inside a composite. They use the captured values for that step. Close playback to see or copy the full model output.
- The orange outline and **Current step** label mark the active node even when you inspect another node. The minimap and timeline mark the same step. Click the node name in the playback bar to pause, select and zoom to the current step.
- Click a marker or the track to pause at a step.
- **Inputs** shows each referenced column as `value.field` with its captured values. Hover over the incoming edge to preview the same columns. Select the producing node to inspect the full output tensor.
- **Composite steps** are grouped in a box on the timeline. Selecting the box previews the composite without advancing the step count. Each dot inside represents a recorded step. For a three-step composite followed by a classifier, playback starts at **0 / 4** with the box highlighted. The first three clicks on **Next** visit the children. The fourth opens the classifier in the parent graph at **4 / 4**.
- Each composite starts expanded. **Double-click its timeline box** to collapse the group into one step. Its square marker shows the number of direct children. Double-click the square to expand the group again. You can also select the group and use the arrow beside its name.
- **Next** and **Play** visit children of expanded groups and skip the children of collapsed groups. **Previous** follows the reverse order. Changing a group pauses playback and reuses the recorded run. **View** opens the child graph and expands its group.
- **Step out** (`↑`) returns to the enclosing step.
- **Child steps** in **Inspector → Execution** or **Step results** lists recorded children in execution order with durations and warnings. Click a child to jump directly to it. You can repeat this inside nested composites. Navigation reuses the original debug run.
- **Execution profile** — after a debug run, click the bar chart on the canvas toolbar. The table starts with the slowest recorded node. Sort by step, name, duration or share of node time. Click a row to jump to that step. The graph uses green for durations below 25% of the slowest step, yellow from 25% to under 75%, and red from 75% upward.
- The profile sums recorded steps in the current graph. Open a composite to see its internal steps separately. Durations come from one run and can round to zero at the browser’s clock resolution.
- **Breakpoints** — right-click an operator or select it and choose **••• → Add breakpoint**. A red dot marks the node and step. Playback pauses when it reaches the node. Choose **Play** to continue. Child breakpoints apply while their group is expanded. A breakpoint on the composite pauses playback before its children. They last until you close or replace the model.
- **Hover over an edge** to see the recorded shape, type and a preview. Numeric tensors also show minimum, maximum and missing count for the captured values.
- **Capture** — choose 50, 256 (default), 1,024 or 4,096 values per tensor. This affects memory used by step snapshots, including nested graphs. Final predictions always use the full inputs.
- Editing the input JSON or changing capture limits clears the previous trace. Failed runs show an error in Debug. If a node fails during execution, any steps recorded for that run remain available for diagnosis.
- The active node gets a blue glow; executed nodes get a green tint; pending nodes are dimmed.
- Input edges to the active node are colored blue; output edges green.
- **Inspector → Execution** shows recorded inputs and outputs, shapes, warnings and explanations. On narrow screens a compact value card also appears beside the active node.
- Press **Shift+F** during playback to maximize the graph. **Step results** follows playback beside the graph or below it on narrow screens. Click a node to pause and preview its recorded values. Press **Esc** to return to the active step.
- Click **Step results** or press **R** to hide or reopen the panel while keeping the current zoom and playback position. On desktop, hiding the inspector also makes this control available in the normal layout.
- The canvas auto-scrolls to keep the active node visible during playback.

### Detail views (right inspector)
The Inspector opens on the model overview. Select a graph item or a name under **Pipeline** to inspect it. Inside a composite, the Inspector shows the composite node when no child is selected. Click empty space in the graph to return to the current composite or, at the top level, the model overview. The Home icon always opens the model overview with your expanded sections and scroll position intact. The Inspector’s **Back** and **Forward** buttons leave a dedicated viewer and show the graph containing the selected item. The canvas toolbar navigates between views.

- **Overview** shows the model name when available, file size, version, format, timestamp, producer, frameworks and imported namespaces. The toolbar keeps the filename visible while you inspect another item.
- **Pipeline** groups inputs, targets, outputs and nodes. Select the arrow or count on the right to expand or collapse a composite node’s children or an input’s features. Select a name to inspect that item. Input details preview the first 10 features. Large top-level groups show 50 entries at a time. Choose **View JSON** in the Pipeline heading to inspect or edit the entire loaded model. Choose **Close JSON** in the same spot to return to the previous view.
- **Cases** lists **Verification**, **Warmup** and **Samples** stored in the model. Select a verification case to inspect its inputs, expected outputs and tolerance. The separate **Verification** section reports runtime results.
- **Resources** lists **Functions** and **Tensors**. Select a function to inspect its signature or a tensor to inspect its values and shape. Both **Cases** and **Resources** open by default with their groups collapsed. Empty sections and groups are hidden.
- **Verification** and **Validation** show status in their headings and expand automatically on failures. Expand a validation issue count to see every path and message.

Selecting an item opens its details in the same panel.

- **Node** — body type, inputs/outputs, attributes, raw JSON. In **Summary** and **Execution**, each output previews up to five field names in column order. Select **Show all** to see the full list. Column indexes start at zero.
- **Tensor entry** — dense matrix view (table for 2-D, flat chips for 1-D/scalar), sparse CSR preview, raw JSON tab
- **Input** — tensor type, shape and a feature list with measure levels, descriptions, value policies and domains. Selecting a feature under **Pipeline → Inputs** highlights its row here.
- **Output** — tensor type, shape, role and binding. Inside a composite graph, select an output to see its **Summary** or open **Raw** for the output JSON.
- **Function** — name, parameter count and result type
- **Verification** — select a case in the overview to inspect its tolerance, input tensors, and expected output tensors. Select a tensor name to see its values.

### Verification
When you open a model with verification cases, the viewer runs them automatically. The Inspector shows **Verification** above **Validation** in the overview. Validation checks the model structure. Verification checks whether the JavaScript runtime (`omle.js`) reproduces the expected outputs for the supplied cases. A pass gives no estimate of predictive accuracy on new data.

Each case link shows its inference time. When there are multiple cases, the summary also shows the total. Select a case name to see its inputs, expected outputs, and tolerance. Timing covers only execution in the JavaScript runtime. A dash means inference could not start.

Passing cases omit output values in the summary. For a mismatch, expand the failed case to compare expected and actual values. Numeric values use the allowed error `atol + rtol × |expected|`. The viewer reports execution errors separately. Choose **Open in Debug** to load the case inputs, then **Run** to inspect the trace.

### Bottom panel tabs
- **Logs** — records model loads, validation issues, verification runs and Debug messages. Click a check summary, issue or failed case to open it in the Inspector. Verification compares JavaScript runtime outputs with the model’s expected outputs and reports inference time. Models without verification cases skip this step, and live Inference edits stay out of the log.
- **Inference** — edit one record on the left and see predictions and class probabilities on the right. The first sample loads automatically when available. Choose **Generate** to fill the form with random values and compare the new prediction with the selected sample.
- **Debug** — Choose **Generate** to create a random input and start debugging immediately. You can also edit the JSON and choose **Run**.

**Inference** and **Debug** share a sample toolbar. Use the arrows to load and run another sample. **Reset** restores the selected sample or the initial inputs if the model has no samples. In Debug, Reset also clears the output and playback. Click **Run** to start a new trace.

### What-if analysis
In **Inference**, edit a field to compare the current prediction with the original sample. The toolbar counts modified fields. Hover over the undo button beside a highlighted field to see its original value, or click it to restore just that field. Numeric inputs also have a slider when the model specifies one finite interval.

The **Change** column shows numeric differences and flags changes in predicted classes or cluster IDs. Probability differences use percentage points (pp). For example, a change from 40% to 55% is +15 pp. The viewer compares each class with its original probability even when the ranking changes.

Selecting another sample starts a new comparison. If the initial inputs produce no prediction, the viewer shows the current prediction alone once the inputs are valid.

## Developing the viewer

The engine, [omle.js](omle.js/), lives beside the viewer in this repository, as an npm
workspace: `npm ci` at the root installs both, and the viewer runs against that
source in `npm run dev`, the tests and both builds, so an engine change shows in
the viewer at once. `npm run test:engine` runs the engine's own tests, and
`npm run typecheck` builds the engine's type declarations before checking the
viewer against them. omle.js is still published to npm as `@openmle/omle`; see
[its contributing guide](omle.js/CONTRIBUTING.md).

The single-file build also refreshes `python/src/omle_viewer/static/viewer.html`.
Install the viewer once with `python -m pip install -e ./python` in your development
environment so the CLI and notebooks use that build. Reopen the CLI viewer or
rerun the notebook display cell after rebuilding. Existing tabs and notebook
outputs contain a snapshot of the viewer.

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

1. **Load a model** — drop a `.json` or `.omle` file onto the welcome page, choose **Open file**, **Paste JSON** or **Load from URL**, or select a row under **Models Catalog**.
2. **Explore the graph** — pan with drag, zoom with scroll. Click a node to inspect it in the right panel.
3. **Trace lineage** — click a node; its upstream and downstream subgraph highlights automatically.
4. **Enter a composite** — click **View** on a composite node to drill into its nested graph. Use the breadcrumb to navigate back.
5. **Run inference** — open **Inference** and edit a number or choose a category. Predictions update automatically without changing the graph. When a model provides no category list, string fields accept free text. For a variable-length basket, enter comma-separated items.
6. **Step through execution** — choose **Open in Debug** to copy the current values into the JSON editor, then click **Run**. Use the playback bar to inspect each node's inputs and outputs.

### Models Catalog

Choose a task, then select a dataset, model and framework in the list.
Opening a row downloads that example from [omle-models](https://github.com/openmle/omle-models/tree/main/models).
Choose **View** in the **Notebook** column to open the corresponding training and export notebook on GitHub in a new tab.
Copy the browser address to share the example. Close the model to return to the same task and page.

The welcome page checks GitHub for an updated list of model paths. It includes
a bundled list if that request fails. Local files and pasted JSON work offline
and stay in your browser.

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

The viewer reads OMLE format 0.7 models, through omle.js 0.7.x.

## Dependencies

| Package | Role |
|---|---|
| `react` + `react-dom` | UI framework |
| `vite` + `@vitejs/plugin-react` | Build tool and dev server |
| `@openmle/omle` ([omle.js](omle.js/), in this repository) | Model IR, validation, engine, and `.omle` binary decoding |

All rendering is pure SVG — no graph-layout or diagramming libraries.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup and the checks a
change needs to pass, and [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) for community
expectations.

## License

Apache-2.0
