import { S3Client } from "@aws-sdk/client-s3";

let client: S3Client | null = null;

/** Internal only; never expose credentials, endpoint or bucket in a response. */
export function configuredVvvionS3() {
  const bucket = process.env.VVVION_S3_BUCKET?.trim();
  const accessKeyId = process.env.VVVION_S3_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.VVVION_S3_SECRET_ACCESS_KEY?.trim();
  if (!bucket || !accessKeyId || !secretAccessKey) return null;
  const endpoint = process.env.VVVION_S3_ENDPOINT?.trim() || "https://slc1.s3.yeapcloud.com";
  const region = process.env.VVVION_S3_REGION?.trim() || "slc1";
  client ??= new S3Client({
    region,
    endpoint,
    forcePathStyle: true,
    maxAttempts: 2,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
    credentials: { accessKeyId, secretAccessKey },
  });
  return { bucket, client };
}
