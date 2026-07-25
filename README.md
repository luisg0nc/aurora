# Aurora

A live 3D visualization of the `control-plane` Kubernetes cluster, built as an object to
look at rather than a tool to use. The control plane is an ivory octahedron, the
worker nodes are hex prisms on a slowly turning ring, and every pod is a small
coloured cube on a shell around its node. Each Kubernetes lifecycle event gets
its own animation: pods bloom when scheduled, strobe red when they crashloop,
implode and shove their neighbours when they get OOM killed, and arc across the
ring as a wireframe ghost when they migrate.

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

- Drag to orbit, scroll to zoom, right-drag or shift-drag to pan.
- Every automatic motion stops the instant you touch the camera and eases
  back a couple of seconds after you let go.
- Click a node or a pod to fly the camera to it and open its panel.
- Escape, or click empty space, to pull back out.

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
