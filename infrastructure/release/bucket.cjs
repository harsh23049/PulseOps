// Run only in the local API container. Real buckets are provisioned separately.
const { S3Client, CreateBucketCommand, HeadBucketCommand } = require('@aws-sdk/client-s3');
const e = process.env;
if (e.S3_ENDPOINT !== 'http://objects:9000' || e.S3_BUCKET !== 'pulse-local')
  throw Error('Local fixture only');
const s = new S3Client({
  endpoint: e.S3_ENDPOINT,
  region: e.S3_REGION,
  forcePathStyle: true,
  credentials: { accessKeyId: e.S3_ACCESS_KEY, secretAccessKey: e.S3_SECRET_KEY },
});
const target = { Bucket: e.S3_BUCKET };
s.send(new HeadBucketCommand(target))
  .catch((err) => {
    if (err.$metadata?.httpStatusCode !== 404) throw err;
    return s.send(new CreateBucketCommand(target));
  })
  .then(() => console.log('Private fixture ready'))
  .catch((e) => {
    console.error(e.name, e.$metadata?.httpStatusCode);
    process.exitCode = 1;
  });
