# @nmnmcc/wsctl-s3

Keeps files and backups of wsctl in buckets of [Amazon S3](https://aws.amazon.com/s3/) and of services that speak its API,
such as MinIO, Ceph, Cloudflare R2, Backblaze B2 or the object storage of Hetzner.

## Settings

- **Service address**: `https`, and the host of the service without the bucket, such as
  `https://s3.eu-central-1.amazonaws.com`.
- **Region**: such as `eu-central-1`. Most services without regions take `us-east-1`.
- **Bucket** and **Name prefix**: where the files lie. With a prefix such as `wsctl/`, the bucket can hold other things too.
- **Bucket in the path**: most services other than AWS want it.
- **Access key** and **Secret key**: of a user who may write, read, list and delete there.

## At the service

1. Make a bucket that is not public.
2. Make a user whose keys may do `s3:PutObject`, `s3:GetObject` and `s3:DeleteObject` with its objects and `s3:ListBucket` with the
   bucket.
