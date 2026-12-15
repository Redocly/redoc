import { RedocStandalone } from 'redoc';

const CAFE =
  'https://cdn.jsdelivr.net/gh/Redocly/redoc@1f67fe5ae769910c1144d76ac0786bcb5499d712/demo/cafe.yaml';

const CAFE_GRPC_OPTIONS = {
  info: { title: 'Cafe gRPC API', version: '1.0.0' },
  servers: [{ url: 'grpcs://grpc.cafe.example.com:443', description: 'Production' }],
};

export function App() {
  if (/^\/grpc(\/|$)/.test(window.location.pathname)) {
    return (
      <RedocStandalone specUrl="/protos/cafe.proto" basePath="/grpc" options={CAFE_GRPC_OPTIONS} />
    );
  }
  return <RedocStandalone specUrl={CAFE} />;
}
