import { describe, it, expect } from 'vitest';

import { channelLink, operationLink, relativeLink } from '../routes.js';

describe('AsyncAPI routes', () => {
  it('builds a lowercased channel link under the tag slug', () => {
    expect(
      channelLink({
        basePath: '/docs/asyncapi',
        tagSlug: 'ride-requests',
        protocolSlug: 'channels',
        channelId: 'rideRequested',
      }),
    ).toBe('/docs/asyncapi/ride-requests/channels/riderequested');
  });

  it('omits the tag segment for an untagged channel', () => {
    expect(
      channelLink({
        basePath: '/docs/asyncapi',
        protocolSlug: 'channels',
        channelId: 'rideRequested',
      }),
    ).toBe('/docs/asyncapi/channels/riderequested');
  });

  it('joins a root or trailing-slash basePath without doubling the slash', () => {
    expect(channelLink({ basePath: '/', protocolSlug: 'topics', channelId: 'Orders' })).toBe(
      '/topics/orders',
    );
    expect(
      channelLink({ basePath: 'docs/asyncapi/', protocolSlug: 'topics', channelId: 'Orders' }),
    ).toBe('docs/asyncapi/topics/orders');
  });

  it('puts an operation link under its channel link', () => {
    expect(operationLink('/docs/asyncapi/channels/riderequested', 'onRideRequested')).toBe(
      '/docs/asyncapi/channels/riderequested/operations/onriderequested',
    );
  });

  it('replaces # in the channel id and operation id with _', () => {
    const channel = channelLink({
      basePath: '/docs/asyncapi',
      protocolSlug: 'channels',
      channelId: 'Rides#Requested',
    });
    expect(channel).toBe('/docs/asyncapi/channels/rides_requested');
    expect(operationLink(channel, 'Rides#OnRequested')).toBe(
      '/docs/asyncapi/channels/rides_requested/operations/rides_onrequested',
    );
  });

  it('makes a lowercased content-relative link with a leading slash and no basePath', () => {
    expect(
      relativeLink('docs/asyncapi/ride-requests/channels/riderequested', 'docs/asyncapi'),
    ).toBe('/ride-requests/channels/riderequested');
    expect(relativeLink('/topics/orders', '/')).toBe('/topics/orders');
    expect(relativeLink('/Topics/Orders', '')).toBe('/topics/orders');
  });
});
