import type { CommandPayload, RunResult } from "../core/protocol.js";
import type { RunnerContext } from "../core/context.js";

export const verb = "SIMULATE_MICROPHONE";

interface SimulateMicrophoneArgs {
  action: "start" | "stop";
  audioUrl?: string;
  loop?: boolean;
  volume?: number; // 0.0 to 1.0
}

export async function execute(cmd: CommandPayload, ctx: RunnerContext): Promise<RunResult> {
  const args = cmd.args as unknown as SimulateMicrophoneArgs;

  try {
    // Validate required args
    if (!args.action) {
      throw new Error("action is required (start or stop)");
    }

    if (args.action === "start") {
      if (!args.audioUrl) {
        throw new Error("audioUrl is required when starting microphone simulation");
      }

      // Inject the microphone simulation script
      await (ctx.page as any).evaluateOnNewDocument(`
        (function() {
          // Store original getUserMedia
          if (!window.__originalGetUserMedia) {
            window.__originalGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
          }

          // Create virtual microphone class
          window.__VirtualMicrophone = class VirtualMicrophone {
            constructor(audioUrl, options = {}) {
              this.audioUrl = audioUrl;
              this.loop = options.loop || false;
              this.volume = options.volume || 1.0;
              this.audio = null;
              this.audioContext = null;
              this.source = null;
              this.gainNode = null;
              this.destination = null;
              this.stream = null;
            }

            async createStream() {
              try {
                // Create audio element
                this.audio = new Audio(this.audioUrl);
                this.audio.crossOrigin = 'anonymous';
                this.audio.loop = this.loop;

                // Wait for audio to load
                await new Promise((resolve, reject) => {
                  this.audio.addEventListener('canplaythrough', resolve, { once: true });
                  this.audio.addEventListener('error', reject, { once: true });
                  this.audio.load();
                });

                // Create AudioContext
                this.audioContext = new (window.AudioContext || window.webkitAudioContext)();

                // Create source from audio element
                this.source = this.audioContext.createMediaElementSource(this.audio);

                // Create gain node for volume control
                this.gainNode = this.audioContext.createGain();
                this.gainNode.gain.value = this.volume;

                // Create destination for MediaStream
                this.destination = this.audioContext.createMediaStreamDestination();

                // Connect nodes: source -> gain -> destination
                this.source.connect(this.gainNode);
                this.gainNode.connect(this.destination);

                // Start playing
                await this.audio.play();

                // Return the MediaStream
                this.stream = this.destination.stream;
                return this.stream;
              } catch (error) {
                console.error('[VirtualMicrophone] Error creating stream:', error);
                throw error;
              }
            }

            stop() {
              if (this.audio) {
                this.audio.pause();
                this.audio.currentTime = 0;
              }
              if (this.audioContext && this.audioContext.state !== 'closed') {
                this.audioContext.close();
              }
              if (this.stream) {
                this.stream.getTracks().forEach(track => track.stop());
              }
            }
          };

          // Start virtual microphone
          window.__virtualMic = new window.__VirtualMicrophone('${args.audioUrl}', {
            loop: ${args.loop || false},
            volume: ${args.volume || 1.0}
          });

          // Override getUserMedia
          navigator.mediaDevices.getUserMedia = async function(constraints) {
            // getUserMedia called with constraints

            // Check if audio is requested and we have a virtual mic
            if (constraints && constraints.audio && window.__virtualMic) {
              // Returning virtual microphone stream
              try {
                const stream = await window.__virtualMic.createStream();
                return stream;
              } catch (error) {
                console.error('[VirtualMicrophone] Failed to create virtual stream:', error);
                // Fall back to original getUserMedia
                return window.__originalGetUserMedia.call(navigator.mediaDevices, constraints);
              }
            }

            // For video or when virtual mic is not active, use original
            return window.__originalGetUserMedia.call(navigator.mediaDevices, constraints);
          };

          // Microphone simulation initialized
        })();
      `);

      // Also inject into the current page context
      await ctx.page.evaluate(`
        if (window.__virtualMic) {
          // Virtual microphone already active, restarting
          window.__virtualMic.stop();
        }
        window.__virtualMic = new window.__VirtualMicrophone('${args.audioUrl}', {
          loop: ${args.loop || false},
          volume: ${args.volume || 1.0}
        });
      `);

      ctx.logger.info("[SIMULATE_MICROPHONE] Started microphone simulation", {
        audioUrl: args.audioUrl,
        loop: args.loop,
        volume: args.volume
      });

      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "passed",
        store: {
          microphoneSimulationActive: true,
          audioUrl: args.audioUrl
        },
      };
    } else if (args.action === "stop") {
      // Stop the virtual microphone
      await ctx.page.evaluate(() => {
        if ((window as any).__virtualMic) {
          (window as any).__virtualMic.stop();
          (window as any).__virtualMic = null;
          // Stopped microphone simulation
        }

        // Restore original getUserMedia
        if ((window as any).__originalGetUserMedia) {
          navigator.mediaDevices.getUserMedia = (window as any).__originalGetUserMedia;
          // Restored original getUserMedia
        }
      });

      ctx.logger.info("[SIMULATE_MICROPHONE] Stopped microphone simulation");

      return {
        id: cmd.id,
        verb: cmd.verb,
        status: "passed",
        store: {
          microphoneSimulationActive: false
        },
      };
    } else {
      throw new Error(`Invalid action: ${args.action}. Must be 'start' or 'stop'`);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    ctx.logger.error("Simulate microphone failed", { error: errorMessage, args });

    return {
      id: cmd.id,
      verb: cmd.verb,
      status: "error",
      error: errorMessage,
    };
  }
}
