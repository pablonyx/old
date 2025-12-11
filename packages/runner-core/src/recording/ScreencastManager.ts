import { Page } from 'playwright-core';

export interface ScreencastOptions {
  format?: 'jpeg' | 'png' | 'webp';
  quality?: number;
  maxWidth?: number;
  maxHeight?: number;
  onFrame?: (frame: ScreencastFrame) => void;
}

export interface ScreencastFrame {
  data: string;  // base64
  metadata: {
    width: number;
    height: number;
    scale: number;
  };
  timestamp: number;
}

export class ScreencastManager {
  private isRecording = false;
  private frameHandler?: (payload: any) => void;

  constructor(private page: Page) {}

  async start(options: ScreencastOptions = {}): Promise<void> {
    if (this.isRecording) {
      throw new Error('Screencast already running');
    }

    const client = await this.page.context().newCDPSession(this.page);

    // Set up frame handler
    this.frameHandler = (payload: any) => {
      if (options.onFrame) {
        options.onFrame({
          data: payload.data,
          metadata: {
            width: payload.metadata.deviceWidth,
            height: payload.metadata.deviceHeight,
            scale: payload.metadata.pageScaleFactor,
          },
          timestamp: Date.now(),
        });
      }

      // Acknowledge frame
      client.send('Page.screencastFrameAck', {
        sessionId: payload.sessionId,
      }).catch(() => {});
    };

    client.on('Page.screencastFrame', this.frameHandler);

    // Start screencast
    await client.send('Page.startScreencast', {
      format: (options.format === 'webp' ? 'jpeg' : options.format) || 'jpeg',
      quality: options.quality || 80,
      maxWidth: options.maxWidth || 1440,
      maxHeight: options.maxHeight || 900,
    });

    this.isRecording = true;
  }

  async stop(): Promise<void> {
    if (!this.isRecording) {
      return;
    }

    const client = await this.page.context().newCDPSession(this.page);

    if (this.frameHandler) {
      client.off('Page.screencastFrame', this.frameHandler);
    }

    await client.send('Page.stopScreencast').catch(() => {});

    this.isRecording = false;
    this.frameHandler = undefined;
  }

  isActive(): boolean {
    return this.isRecording;
  }
}
