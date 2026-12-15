# Grasshopper Compute viewer

Serve this directory with a static web server and open index.html over HTTP.
For example, with Node installed, run `npx http-server . -p 8080` and open
[localhost:8080](http://localhost:8080). The page imports Three.js and
rhino3dm from unpkg. No build step is needed.

## Try it

1. Start Rhino Compute. Local mode uses `http://localhost:6001/`.
   Remote mode accepts a server URL and an optional API key over HTTPS.
   The server must allow requests from the page's origin.
2. Click **Compute** to run the bundled delaunay.gh. Change point count,
   extents or randomize the samples. Orange points update locally.
3. Choose a .gh or .ghx and click **Discover inputs**. This sends the
   file to the selected Compute server. Use definitions and servers you trust.
4. Edit the controls and click **Compute**. **Live update** sends another
   solve after 350 ms of inactivity. Leave it off for expensive definitions.
5. Toggle individual outputs or use **Fit view** after a large change.
   **Reset inputs** rebuilds controls from the discovered defaults.

## Prepare a definition

Expose named inputs and outputs for Compute using Grasshopper's contextual
Get components and Context Bake. For single values set the maximum item
count to one. Give numeric inputs a minimum and maximum for a slider.
Check that the server has the plug-ins the definition needs.

Lists use JSON such as `[2,4,8]`. A point is `{"X":1,"Y":2,"Z":0}`.
For tree access, use paths mapped to lists, for example
`{"0":[2,4],"1;0":[8]}`. The advanced editor expects the JSON representation
accepted by the server for that parameter. Custom plug-in types may require
a dedicated conversion.

## Follow one request

- [script.js](script.js) selects the file, handles the form and ignores superseded requests.
  The bundled example includes a known points input so it can skip discovery.
- [compute.js](compute.js) sends the base64 file as `algo` to POST /io.
  POST /grasshopper also receives `values`, one named tree per input.
- [inputs.js](inputs.js) creates controls from metadata. Each control returns
  a function that reads its current value when a solve starts.
- [viewer.js](viewer.js) visits every output branch. Curves and untrimmed
  surfaces use sampled previews. Breps use embedded render meshes or edges.
  For reliable shaded previews of trimmed geometry, output a mesh from Grasshopper.
