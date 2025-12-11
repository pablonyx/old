import { S3Client, PutObjectCommand } from "@aws-sdk/client-s3";
import { gzipSync } from "node:zlib";
import type { Logger } from "./context.js";

export class S3Uploader {
  private s3Client: S3Client;
  private bucket: string;
  private logger: Logger;

  constructor(logger: Logger) {
    this.logger = logger;
    this.bucket = process.env['S3_BUCKET'] || "keystone-runs-prod";

    // Log S3 configuration for debugging
    this.logger.info("S3Uploader configuration", {
      bucket: this.bucket,
      region: process.env['AWS_REGION'] || "us-west-1",
      hasAccessKey: !!process.env['AWS_ACCESS_KEY_ID'],
      hasSecretKey: !!process.env['AWS_SECRET_ACCESS_KEY'],
      envS3Bucket: process.env['S3_BUCKET'],
      envAwsRegion: process.env['AWS_REGION']
    });

    const credentials: any = {
      accessKeyId: process.env['AWS_ACCESS_KEY_ID'] || "",
      secretAccessKey: process.env['AWS_SECRET_ACCESS_KEY'] || "",
    };

    if (process.env['AWS_SESSION_TOKEN']) {
      credentials.sessionToken = process.env['AWS_SESSION_TOKEN'];
    }

    this.s3Client = new S3Client({
      region: process.env['AWS_REGION'] || "us-west-1",
      credentials,
    });
  }

  async uploadJson(key: string, data: any): Promise<void> {
    try {
      const body = JSON.stringify(data, null, 2);

      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: body,
          ContentType: "application/json",
        })
      );

      this.logger.info(`Successfully uploaded to S3`, {
        bucket: this.bucket,
        key: key,
        url: `s3://${this.bucket}/${key}`
      });
    } catch (error) {
      this.logger.error(`Failed to upload ${key} to S3`, { error });
      throw error;
    }
  }

  async uploadGzipped(key: string, data: string): Promise<void> {
    try {
      const gzipped = gzipSync(Buffer.from(data, "utf8"));

      await this.s3Client.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: gzipped,
          ContentType: "application/x-ndjson",
          ContentEncoding: "gzip",
        })
      );

      this.logger.info(`Successfully uploaded compressed to S3`, {
        bucket: this.bucket,
        key: key,
        url: `s3://${this.bucket}/${key}`
      });
    } catch (error) {
      this.logger.error(`Failed to upload ${key} to S3`, { error });
      throw error;
    }
  }

  async uploadTestArtifacts(
    runId: string,
    timeline: any,
    rrwebEvents: any[] = [],
    consoleLogs: string = "",
    networkHAR: any = null,
    timelineWithEntries?: any
  ): Promise<void> {
    const prefix = `runs/${runId}`;

    try {
      // Upload timeline.json with entries if provided, otherwise use basic timeline
      if (timelineWithEntries) {
        // Frontend expects timeline with entries array
        const timelineData = {
          runId: timelineWithEntries.runId,
          entries: timelineWithEntries.entries,
          // Add frame manifest reference
          frameManifest: {
            frames: [],
            totalFrames: 0,
            fps: 0,
            duration: 0
          },
          // Include the original events data for backward compatibility
          events: timeline.events,
          startTime: timeline.startTime,
          endTime: timeline.endTime,
          status: timeline.status
        };

        this.logger.info('[S3Uploader] Uploading timeline with entries:', {
          entriesCount: timelineWithEntries.entries?.length || 0,
          consoleEntries: timelineWithEntries.entries?.filter((e: any) => e.type === 'console').length || 0,
          networkEntries: timelineWithEntries.entries?.filter((e: any) => e.type === 'network').length || 0,
          entryTypes: [...new Set(timelineWithEntries.entries?.map((e: any) => e.type) || [])]
        });

        await this.uploadJson(`${prefix}/timeline.json`, timelineData);
      } else {
        this.logger.info('[S3Uploader] Uploading basic timeline (no entries)');
        await this.uploadJson(`${prefix}/timeline.json`, timeline);
      }

      // Upload actual rrweb events
      if (rrwebEvents.length > 0) {
        const rrwebNdjson = rrwebEvents.map(e => JSON.stringify(e)).join('\n');
        await this.uploadGzipped(`${prefix}/rrweb.ndjson.gz`, rrwebNdjson);
        this.logger.info(`Uploaded ${rrwebEvents.length} rrweb events`);
      } else {
        // Upload empty file if no events
        await this.uploadGzipped(`${prefix}/rrweb.ndjson.gz`, "");
      }

      // Upload actual console logs
      if (consoleLogs) {
        await this.uploadGzipped(`${prefix}/console.ndjson.gz`, consoleLogs);
        this.logger.info(`Uploaded console logs`);
      } else {
        await this.uploadGzipped(`${prefix}/console.ndjson.gz`, "");
      }

      // Upload actual network HAR data
      if (networkHAR) {
        await this.uploadGzipped(`${prefix}/network.har.gz`, JSON.stringify(networkHAR));
        this.logger.info(`Uploaded network HAR with ${networkHAR.log.entries.length} entries`);
      } else {
        // Upload empty HAR if no data
        await this.uploadGzipped(`${prefix}/network.har.gz`, JSON.stringify({
          log: {
            version: "1.2",
            creator: { name: "runner-v2", version: "0.1.0" },
            entries: []
          }
        }));
      }

      // Create comprehensive manifest.json
      const manifest = {
        runId,
        version: "1.0",
        recordedAt: timeline.startTime,
        stepsCount: timeline.events.length,
        hasLogs: consoleLogs.length > 0,
        hasNetwork: networkHAR && networkHAR.log.entries.length > 0,
        hasScreenshots: timeline.events.some((e: any) => e.screenshot),
        hasFrames: false, // Frame streaming is handled separately
        hasRrweb: rrwebEvents.length > 0,
        rrwebEventCount: rrwebEvents.length
      };
      await this.uploadJson(`${prefix}/manifest.json`, manifest);

      // Create frames manifest (empty for now as frames are streamed)
      const framesManifest = {
        frames: [],
        totalFrames: 0,
        fps: 0,
        duration: 0,
      };
      await this.uploadJson(`${prefix}/frames/manifest.json`, framesManifest);

      this.logger.info(`All artifacts uploaded for run ${runId}`);
    } catch (error) {
      this.logger.error(`Failed to upload artifacts for run ${runId}`, { error });
      // Don't throw - we don't want to fail the test run due to artifact upload failure
    }
  }
}
