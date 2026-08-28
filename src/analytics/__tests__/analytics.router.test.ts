import supertest from 'supertest';
import express from 'express';
import { createAnalyticsRouter } from '../analytics.router';

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use(createAnalyticsRouter({} as never));
  return app;
}

const validEvent = {
  event_name: 'thought_captured',
  timestamp: new Date().toISOString(),
  device_type: 'mobile',
  connection_type: '4g',
  properties: { source: 'voice' },
};

describe('POST /api/analytics/events', () => {
  let request: ReturnType<typeof supertest>;

  beforeAll(() => {
    request = supertest(buildApp());
  });

  it('returns 202 for a valid batch of 1 event', async () => {
    const res = await request
      .post('/analytics/events')
      .send([validEvent]);
    expect(res.status).toBe(202);
    expect(res.body.accepted).toBe(1);
  });

  it('accepts a batch of multiple events', async () => {
    const events = Array.from({ length: 5 }, (_, i) => ({
      ...validEvent,
      event_name: `event_${i}`,
    }));
    const res = await request.post('/analytics/events').send(events);
    expect(res.status).toBe(202);
    expect(res.body.accepted).toBe(5);
  });

  it('returns 400 for an empty array', async () => {
    const res = await request.post('/analytics/events').send([]);
    expect(res.status).toBe(400);
  });

  it('returns 400 for an array exceeding 50 events', async () => {
    const events = Array.from({ length: 51 }, () => validEvent);
    const res = await request.post('/analytics/events').send(events);
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid timestamp', async () => {
    const res = await request
      .post('/analytics/events')
      .send([{ ...validEvent, timestamp: 'not-a-date' }]);
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid device_type', async () => {
    const res = await request
      .post('/analytics/events')
      .send([{ ...validEvent, device_type: 'smartfridge' }]);
    expect(res.status).toBe(400);
  });

  it('accepts optional user_id_hash', async () => {
    const res = await request
      .post('/analytics/events')
      .send([{ ...validEvent, user_id_hash: 'abc123' }]);
    expect(res.status).toBe(202);
  });

  it('accepts events without optional properties', async () => {
    const { properties: _p, ...minimal } = validEvent;
    const res = await request.post('/analytics/events').send([minimal]);
    expect(res.status).toBe(202);
  });
});
