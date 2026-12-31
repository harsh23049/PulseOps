# pulseops-node 0.1.0

Unpublished CommonJS SDK for Node 20+ and Express 4.18 or 5. Install the reviewed archive with `npm install ./pulseops-node-0.1.0.tgz`. Verify its SHA-256 against the distributor's separately supplied checksum. TypeScript consumers need compatible Node and Express declarations.

```js
const { PulseOps } = require('pulseops-node')
const client = new PulseOps({
  apiKey: process.env.PULSEOPS_API_KEY,
  endpoint: process.env.PULSEOPS_ENDPOINT,
  serviceName: 'orders'
})
app.use(client.middleware())
// Register application routes here
app.use(client.errorMiddleware())
// Install your own error handler last
```

Use the HTTPS API origin, a dedicated environment key and route templates. Keep credentials out of the browser. The SDK batches completed requests and excludes headers, cookies, query strings and bodies. Delivery is best effort. Call `await client.close()` during graceful shutdown. Check the selected environment and key expiry if no telemetry appears.

No public redistribution license has been granted. Obtain permission before distributing the archive.
