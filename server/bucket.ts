import { AwsClient } from 'aws4fetch'

/** Where release files live: a private Railway bucket (S3-compatible). */
export interface Bucket {
  /** The file's text, or null if there's no such file. */
  read(key: string): Promise<string | null>
  write(key: string, body: Uint8Array<ArrayBuffer> | string, contentType: string): Promise<void>
  /** A link anyone can download the file from, for the next few minutes. */
  signedUrl(key: string, options?: { seconds?: number; filename?: string }): Promise<string>
}

export interface BucketConfig {
  name: string
  endpoint: string
  region: string
  accessKeyId: string
  secretAccessKey: string
}

/** Railway passes the bucket's credentials as RELEASES_* variables (see .railway/railway.ts). */
export function bucketConfigFromEnv(env: NodeJS.ProcessEnv = process.env): BucketConfig | null {
  const name = env.RELEASES_BUCKET
  const endpoint = env.RELEASES_ENDPOINT
  const accessKeyId = env.RELEASES_ACCESS_KEY_ID
  const secretAccessKey = env.RELEASES_SECRET_ACCESS_KEY
  if (!name || !endpoint || !accessKeyId || !secretAccessKey) return null
  return { name, endpoint, region: env.RELEASES_REGION || 'auto', accessKeyId, secretAccessKey }
}

export function s3Bucket(config: BucketConfig): Bucket {
  const aws = new AwsClient({ accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey, service: 's3', region: config.region })
  // Virtual-hosted style: https://<bucket>.<endpoint host>/<key>
  const base = new URL(config.endpoint)
  base.hostname = `${config.name}.${base.hostname}`
  const urlFor = (key: string) => new URL('/' + key.split('/').map(encodeURIComponent).join('/'), base)

  return {
    async read(key) {
      const res = await aws.fetch(urlFor(key))
      if (res.status === 404) return null
      if (!res.ok) throw new Error(`Reading ${key} from the bucket failed: ${res.status} ${await res.text()}`)
      return res.text()
    },
    async write(key, body, contentType) {
      const res = await aws.fetch(urlFor(key), { method: 'PUT', body, headers: { 'Content-Type': contentType } })
      if (!res.ok) throw new Error(`Writing ${key} to the bucket failed: ${res.status} ${await res.text()}`)
    },
    async signedUrl(key, { seconds = 600, filename } = {}) {
      const url = urlFor(key)
      url.searchParams.set('X-Amz-Expires', String(seconds))
      if (filename) url.searchParams.set('response-content-disposition', `attachment; filename="${filename}"`)
      const signed = await aws.sign(url.toString(), { method: 'GET', aws: { signQuery: true } })
      return signed.url
    },
  }
}
