retro-board

## Local development: cross-profile Chrome on one machine

When testing the P2P sync features across two Chrome *profiles* on the same machine, each profile's WebRTC offer carries anonymised `*.local` mDNS hostnames instead of your real local IP. The profiles can't resolve each other's mDNS names, so ICE never picks a candidate pair and the WebRTC data channel never opens — the app will show "Wrong password" after the 5 s canary timeout even when the password is correct.

To work around it for local dev, in each profile visit `chrome://flags/#enable-webrtc-hide-local-ips-with-mdns` and set it to **Disabled**, then restart Chrome. Two tabs within a single profile don't need this — they sync via the shared IndexedDB broadcast channel.

Doesn't affect real deployments: this only bites when two Chrome profiles on the same host are trying to WebRTC to each other on localhost.
