import { createApp } from './app';

const port = Number(process.env.PORT ?? 3001);
const app = createApp();

export default {
  port,
  fetch: app.fetch,
};
