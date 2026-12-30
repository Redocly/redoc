# Redoc in React

Vite + React + TypeScript. `<RedocStandalone>` rendering the Cafe API from a URL, and the Cafe gRPC
API from `.proto` files at `/grpc`.

## Run

```bash
npm install
npm run dev
```

That opens http://localhost:5173, and the gRPC page at http://localhost:5173/grpc.

## Use it in your app

```bash
npm install redoc react react-dom styled-components react-router @redocly/config
```

```tsx
import { RedocStandalone } from 'redoc';

<RedocStandalone specUrl="/your-api.yaml" />;
```

Put `your-api.yaml` in `public/` so Vite serves it at `/your-api.yaml`; a file elsewhere in the
project is not served, and the dev server answers with `index.html` instead.

The spec type (OpenAPI, AsyncAPI, GraphQL or gRPC) is detected from the document; to mount the docs under
a sub-path pass `basePath`.

## gRPC

```tsx
<RedocStandalone
  specUrl="/protos/your-api.proto"
  options={{
    info: { title: 'Your API', version: '1.0.0' },
    servers: [{ url: 'grpcs://grpc.example.com:443' }],
  }}
/>;
```

Point `specUrl` at the `.proto` file that declares the services. Redoc fetches each file it imports
from the same folder, by its import path, so put the files in `public/` together. The well-known
types (`google/protobuf/*`) and the common Google API annotations, such as
`google/api/annotations.proto`, are built in; you do not serve them.

A `.proto` file has no title or servers: the `info` and `servers` options supply them. To parse the
files at build time or on a server instead, use `parseProto` from `redoc` and pass its result in
`spec`.

## Docker

`docker/` is the production recipe (and what CI tests): `npm run build`, then nginx serving
`dist/`. `npm run dev` does not use any of it — the Vite dev server has this built in. The nginx
config adds the one thing a static server lacks: a SPA fallback, because Redoc deep links such as
`/orders/listOrders` are client-side routes and a hard reload on one must still get `index.html`.

```bash
docker build -f docker/Dockerfile -t redoc-react .
docker run --rm -p 8080:80 redoc-react
```
