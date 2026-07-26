# Aurora

A live 3D visualization of the `control-plane` Kubernetes cluster, built as an object to
look at rather than a tool to use. The control plane is an ivory octahedron, the
worker nodes are hex prisms on a slowly turning ring, and every pod is a small
coloured cube on a shell around its node. Each Kubernetes lifecycle event gets
its own animation: pods bloom when scheduled, strobe red when they crashloop,
implode and shove their neighbours when they get OOM killed, and arc across the
ring as a wireframe ghost when they migrate.

Load has one visual language throughout: **CPU is how fast a thing moves,
memory is how much space it takes**. A busy node breathes quickly and a full
one is filled to the rim by an inner hex; a busy pod tumbles faster and a
memory-hungry one is visibly larger than its neighbours. The control plane
plays the same game, spinning up with CPU and swelling its inner octahedron
with memory. Pod memory and CPU are log-scaled, because both span three
orders of magnitude and a linear ramp would show nothing but the outliers.

Pods also show **headroom**: how close each one is to its own CPU or memory
limit. A pod under pressure drifts outward from its node, so a struggling node
reads as a silhouette of cubes flung wide. This is a different question from
size, and often disagrees with it: on the real cluster a 232Mi media-server pod
with a 4Gi ceiling sits calm and close in, while a 103Mi metrics-agent pod limited to
200Mi is the hottest thing on the node.

The motes travelling the links are the cluster's pulse: one leaves a node
for the control plane each time its kubelet renews its lease, about every
ten seconds. Nothing else rides the links at rest, so when a kubelet dies
its link simply falls silent, seconds before the node greys out.

It carries the visual language of the background animation on
[luisg.me](https://luisg.me): warm charcoal, ivory wireframes, one accent red,
taxonomy hues, ambient dust.

## Running it

```bash
npm install
npm run dev          # chaos mode: a synthetic cluster that misbehaves on purpose
```

Then open http://localhost:5173.

Chaos mode is the development environment. A crashloop animation cannot be
iterated on against a cluster that crashloops once a day, so `--fake` runs a
scripted cluster that produces every event kind on a loop. It speaks the exact
same protocol as the real thing.

To watch the actual cluster instead:

```bash
npm run build
node server/dist/main.js     # uses your kubeconfig
```

## Interacting

**Mouse and trackpad**

- Drag to orbit; a quick flick throws it and it coasts to a stop.
- Scroll to zoom. A trackpad pinch (ctrl+wheel) gets a finer step.
- Middle-drag, right-drag or shift-drag to pan.
- `R` or `Home` recentres and re-frames.

**Touch**

- One finger orbits.
- Two fingers pinch to zoom and drag to pan, at the same time.
- Tap a node or pod to select it; a pinch never counts as a tap.

Either way, clicking a node or a pod flies the camera to it and opens its
panel, and Escape or a tap on empty space pulls back out. Every automatic
motion stops the instant you touch the camera and eases back a couple of
seconds after you let go.

The camera frames itself to the viewport, so the whole cluster fits on a
phone in portrait as well as on a wide monitor, and re-frames when the
device rotates. On narrow screens the info panel becomes a bottom sheet
rather than a floating card, so it never covers what it describes.

## The rail

On desktop a floating panel sits over the left of the scene: the cluster's
node and pod counts with aggregate CPU and memory, every namespace with its
colour and pod count, and a short list of what just happened.

Hovering a namespace previews it; the rest of the cluster recedes into the
dark while that namespace stays lit. Clicking pins it, and several can be
pinned at once. Focus **ghosts rather than hides**: the other pods shrink and
grey out but stay where they are, so you keep the cluster's full shape while
your namespace lights up inside it. Seeing that `longhorn-system` is spread
evenly across all four nodes while `media` sits almost entirely on one is the
point, and hiding the rest would throw that away.

The rail is desktop only. On a phone it would cover the thing it describes.

## How it fits together

```
shared/     the wire protocol and the colour palette, imported by both sides
server/     watches the Kubernetes API, derives semantic events, serves the app
web/        three.js scene, animations, camera, the one info panel
deploy/     namespace, read-only RBAC, deployment, service, ingress
```

The browser never parses Kubernetes. The server translates raw API churn into a
small closed vocabulary of semantic events (`pod.oomkilled`, `node.recovered`,
and so on) and the scene maps each one to an animation.

## Deploying

Aurora runs in-cluster behind Traefik at `aurora.local`. The image is built by
GitHub Actions for amd64 and arm64 (`worker-1` and `worker-2` are Raspberry Pis)
and published to `ghcr.io/luisg0nc/aurora`.

```bash
kubectl apply -k deploy/
```

On the control-plane cluster this is done through Flux rather than by hand: copy
`deploy/` into `apps/aurora/` in the `cluster-gitops` repository and add a matching
`clusters/control-plane/apps/apps-aurora.yaml` Kustomization. Flux only watches the
latter path.

Aurora is read-only. Its ClusterRole grants `get`, `list` and `watch` on nodes,
pods, events and kubelet leases, plus reads on `metrics.k8s.io`. There are no
write verbs.

## Tests

```bash
npm test
```

The event derivation reducer is where bugs would actually live, so that is where
the tests are. The scene is verified by watching chaos mode.
