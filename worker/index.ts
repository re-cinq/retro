import { SignalingRoom } from './signaling-do';

export { SignalingRoom };

export interface Env {
  SIGNALING: DurableObjectNamespace;
  ASSETS: Fetcher;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === '/signaling' || url.pathname.startsWith('/signaling/')) {
      // One DO instance fans out every topic. Subscriber routing happens
      // inside the DO; if the single-instance WebSocket ceiling ever becomes
      // a bottleneck we can shard by hashing topic -> id.
      const id = env.SIGNALING.idFromName('main');
      return env.SIGNALING.get(id).fetch(request);
    }

    return env.ASSETS.fetch(request);
  },
};
