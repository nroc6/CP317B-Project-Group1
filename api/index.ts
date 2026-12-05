// Vercel runs the whole Express API as this one function (see vercel.json).
import { createApp } from '../server/app.js';

export default createApp();
