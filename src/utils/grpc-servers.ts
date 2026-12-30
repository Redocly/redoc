type Server = { url: string };

const isGrpcServer = ({ url }: Server): boolean => /^grpcs?:\/\//.test(url);

export function grpcServers<T extends Server>(servers: T[] = []): T[] {
  const own = servers.filter(isGrpcServer);
  return own.length > 0 ? own : servers;
}

export function httpServers<T extends Server>(servers: T[] = []): T[] {
  return servers.filter((server) => !isGrpcServer(server));
}
