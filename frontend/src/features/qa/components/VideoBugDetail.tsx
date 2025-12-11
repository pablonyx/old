'use client';

import { useState, useRef, useEffect } from 'react';
import { cn } from '@/lib/utils';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { ScrollArea } from '@/shared/ui/scroll-area';
import {
  Play,
  Pause,
  Maximize,
  Minimize,
  Copy,
  AlertCircle,
  WifiOff,
  Code,
  FastForward,
  Rewind
} from 'lucide-react';
import rrwebPlayer from 'rrweb-player';
import 'rrweb-player/dist/style.css';
import { BugDetail, TimelineMarker, ContextPanelData } from '../types/video-bugs';
import { formatDistanceToNow, format } from 'date-fns';
import { toast } from 'sonner';

interface VideoBugDetailProps {
  bug: BugDetail;
  onClose?: () => void;
}

export function VideoBugDetail({ bug, onClose }: VideoBugDetailProps) {
  const playerContainerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<any>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [selectedTab, setSelectedTab] = useState<'network' | 'console' | 'dom'>('network');

  // Initialize rrweb player
  useEffect(() => {
    if (playerContainerRef.current && bug.rrweb_events?.length > 0) {
      // Clear existing player
      if (playerRef.current) {
        playerRef.current.destroy();
      }

      // Create new player instance
      playerRef.current = new rrwebPlayer({
        target: playerContainerRef.current,
        props: {
          events: bug.rrweb_events,
          width: playerContainerRef.current.offsetWidth,
          height: 600,
          autoPlay: false,
          showController: false, // We'll use custom controls
          skipInactive: true,
          triggerFocus: false,
        }
      });

      // Set up event listeners
      const player = playerRef.current;

      player.addEventListener('play', () => setIsPlaying(true));
      player.addEventListener('pause', () => setIsPlaying(false));
      player.addEventListener('finish', () => {
        setIsPlaying(false);
        setCurrentTime(duration);
      });

      // Get duration
      const metadata = player.getMetaData();
      if (metadata) {
        setDuration(metadata.totalTime);
      }

      // Update current time
      const timeUpdateInterval = setInterval(() => {
        if (player.getCurrentTime) {
          setCurrentTime(player.getCurrentTime());
        }
      }, 100);

      return () => {
        clearInterval(timeUpdateInterval);
        if (playerRef.current) {
          playerRef.current.destroy();
        }
      };
    }
  }, [bug.rrweb_events]);

  // Create timeline markers
  const timelineMarkers: TimelineMarker[] = [
    ...bug.steps.map((step, idx) => ({
      timestamp: step.timestamp,
      type: 'action' as const,
      label: `Step ${idx + 1}: ${step.type}`,
      color: step.success ? '#10b981' : '#ef4444',
      isError: !step.success
    })),
    ...bug.network_requests
      .filter(req => req.status >= 400)
      .map(req => ({
        timestamp: req.timestamp,
        type: 'network' as const,
        label: `${req.method} ${req.status}`,
        color: '#f59e0b',
        isError: true
      })),
    ...bug.console_logs
      .filter(log => log.level === 'error')
      .map(log => ({
        timestamp: log.timestamp,
        type: 'console' as const,
        label: 'Console Error',
        color: '#ef4444',
        isError: true
      }))
  ].sort((a, b) => a.timestamp - b.timestamp);

  // Player controls
  const handlePlayPause = () => {
    if (playerRef.current) {
      if (isPlaying) {
        playerRef.current.pause();
      } else {
        playerRef.current.play();
      }
    }
  };

  const handleSeek = (time: number) => {
    if (playerRef.current) {
      playerRef.current.goto(time);
      setCurrentTime(time);
    }
  };

  const handleJumpToError = () => {
    const errorStep = bug.steps[bug.failed_step_index];
    if (errorStep && playerRef.current) {
      const jumpTime = Math.max(0, errorStep.timestamp - 5000); // 5 seconds before error
      handleSeek(jumpTime);
      playerRef.current.play();
    }
  };

  const handleSpeedChange = (speed: number) => {
    if (playerRef.current) {
      playerRef.current.setSpeed(speed);
      setPlaybackSpeed(speed);
    }
  };

  const formatTime = (ms: number) => {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  };

  // Context panel data
  const contextData: ContextPanelData = {
    network: {
      requests: bug.network_requests,
      errorCount: bug.network_requests.filter(r => r.status >= 400).length,
      totalDuration: bug.network_requests.reduce((sum, r) => sum + r.duration_ms, 0)
    },
    console: {
      logs: bug.console_logs,
      errorCount: bug.console_logs.filter(l => l.level === 'error').length,
      warningCount: bug.console_logs.filter(l => l.level === 'warn').length
    },
    dom: {
      snapshots: bug.dom_snapshots,
      currentSnapshot: bug.dom_snapshots.find(s => s.timestamp <= currentTime)
    }
  };

  const copyReproductionSteps = () => {
    navigator.clipboard.writeText(bug.reproduction_yaml);
    toast.success('Reproduction steps copied to clipboard');
  };

  return (
    <div className="flex flex-col h-full bg-gray-50">
      {/* Header */}
      <div className="bg-white border-b px-6 py-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold mb-2">{bug.error_message}</h1>
            <div className="flex items-center gap-3">
              <Badge className={cn(
                'text-xs',
                bug.severity === 'critical' ? 'bg-red-100 text-red-700' :
                bug.severity === 'high' ? 'bg-orange-100 text-orange-700' :
                bug.severity === 'medium' ? 'bg-yellow-100 text-yellow-700' :
                'bg-gray-100 text-gray-700'
              )}>
                {bug.severity}
              </Badge>
              <Badge variant="outline" className="text-xs">
                {bug.error_type.replace(/_/g, ' ')}
              </Badge>
              {bug.last_seen_at && (
                <span className="text-sm text-gray-500">
                  Last seen {(() => {
                    try {
                      const date = new Date(bug.last_seen_at);
                      if (isNaN(date.getTime())) {
                        return 'recently';
                      }
                      return formatDistanceToNow(date) + ' ago';
                    } catch {
                      return 'recently';
                    }
                  })()}
                </span>
              )}
              {bug.occurrence_count > 1 && (
                <Badge variant="secondary" className="text-xs">
                  Occurred {bug.occurrence_count} times
                </Badge>
              )}
            </div>
          </div>
          {onClose && (
            <Button variant="ghost" onClick={onClose}>×</Button>
          )}
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Main Content - Video Player */}
        <div className="flex-1 flex flex-col">
          {/* Player Container */}
          <div className={cn(
            "relative bg-black",
            isFullscreen ? "fixed inset-0 z-50" : ""
          )}>
            <div ref={playerContainerRef} className="w-full h-full" />

            {/* Custom Controls Overlay */}
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 to-transparent p-4">
              {/* Timeline with markers */}
              <div className="relative mb-4">
                <div
                  className="h-2 bg-white/20 rounded-full cursor-pointer"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const x = e.clientX - rect.left;
                    const percentage = x / rect.width;
                    handleSeek(percentage * duration);
                  }}
                >
                  <div
                    className="h-full bg-blue-500 rounded-full"
                    style={{ width: `${(currentTime / duration) * 100}%` }}
                  />

                  {/* Timeline markers */}
                  {timelineMarkers.map((marker, idx) => (
                    <div
                      key={idx}
                      className="absolute top-0 w-1 h-full cursor-pointer group"
                      style={{
                        left: `${(marker.timestamp / duration) * 100}%`,
                        backgroundColor: marker.color
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSeek(marker.timestamp);
                      }}
                    >
                      <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 bg-black/90 text-white text-xs px-2 py-1 rounded whitespace-nowrap opacity-0 group-hover:opacity-100 transition-opacity">
                        {marker.label}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Time display */}
                <div className="flex justify-between text-xs text-white mt-1">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(duration)}</span>
                </div>
              </div>

              {/* Control buttons */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-white hover:bg-white/20"
                    onClick={handlePlayPause}
                  >
                    {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-white hover:bg-white/20"
                    onClick={() => handleSeek(Math.max(0, currentTime - 10000))}
                  >
                    <Rewind className="h-4 w-4" />
                  </Button>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-white hover:bg-white/20"
                    onClick={() => handleSeek(Math.min(duration, currentTime + 10000))}
                  >
                    <FastForward className="h-4 w-4" />
                  </Button>

                  <Button
                    size="sm"
                    variant="destructive"
                    className="ml-4"
                    onClick={handleJumpToError}
                  >
                    <AlertCircle className="h-4 w-4 mr-1" />
                    Jump to Error
                  </Button>
                </div>

                <div className="flex items-center gap-2">
                  {/* Speed control */}
                  <select
                    value={playbackSpeed}
                    onChange={(e) => handleSpeedChange(Number(e.target.value))}
                    className="bg-transparent text-white text-sm border border-white/20 rounded px-2 py-1"
                  >
                    <option value="0.5">0.5x</option>
                    <option value="1">1x</option>
                    <option value="1.5">1.5x</option>
                    <option value="2">2x</option>
                  </select>

                  <Button
                    size="sm"
                    variant="ghost"
                    className="text-white hover:bg-white/20"
                    onClick={() => setIsFullscreen(!isFullscreen)}
                  >
                    {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
                  </Button>
                </div>
              </div>
            </div>
          </div>

          {/* Analysis Section */}
          <Card className="m-4">
            <CardHeader>
              <CardTitle className="text-lg">Analysis</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <h4 className="font-medium mb-2">Summary</h4>
                <p className="text-sm text-gray-600">{bug.natural_language_summary}</p>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <h4 className="font-medium mb-2 text-green-700">Expected</h4>
                  <p className="text-sm text-gray-600">{bug.expected_behavior}</p>
                </div>
                <div>
                  <h4 className="font-medium mb-2 text-red-700">Actual</h4>
                  <p className="text-sm text-gray-600">{bug.actual_behavior}</p>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <h4 className="font-medium">Reproduction Steps</h4>
                  <Button size="sm" variant="outline" onClick={copyReproductionSteps}>
                    <Copy className="h-4 w-4 mr-1" />
                    Copy YAML
                  </Button>
                </div>
                <pre className="text-xs bg-gray-100 p-3 rounded overflow-x-auto">
                  {bug.reproduction_yaml}
                </pre>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Context Panel */}
        <div className="w-96 bg-white border-l">
          <Tabs value={selectedTab} onValueChange={(v) => setSelectedTab(v as any)}>
            <TabsList className="w-full rounded-none border-b">
              <TabsTrigger value="network" className="flex-1">
                <WifiOff className="h-4 w-4 mr-1" />
                Network ({contextData.network.errorCount})
              </TabsTrigger>
              <TabsTrigger value="console" className="flex-1">
                <AlertCircle className="h-4 w-4 mr-1" />
                Console ({contextData.console.errorCount})
              </TabsTrigger>
              <TabsTrigger value="dom" className="flex-1">
                <Code className="h-4 w-4 mr-1" />
                DOM
              </TabsTrigger>
            </TabsList>

            <ScrollArea className="h-[calc(100vh-200px)]">
              <TabsContent value="network" className="p-4 space-y-2">
                {contextData.network.requests.map((req, idx) => {
                  const isError = req.status >= 400;
                  const isActive = req.timestamp <= currentTime &&
                    currentTime <= req.timestamp + req.duration_ms;

                  return (
                    <div
                      key={idx}
                      className={cn(
                        "p-3 rounded-lg border text-sm cursor-pointer transition-all",
                        isError ? "border-red-200 bg-red-50" : "border-gray-200",
                        isActive && "ring-2 ring-blue-500"
                      )}
                      onClick={() => handleSeek(req.timestamp)}
                    >
                      <div className="flex items-center justify-between mb-1">
                        <span className={cn(
                          "font-mono text-xs",
                          isError ? "text-red-700" : "text-gray-700"
                        )}>
                          {req.method} {req.status}
                        </span>
                        <span className="text-xs text-gray-500">{req.duration_ms}ms</span>
                      </div>
                      <div className="text-xs text-gray-600 truncate">{req.url}</div>
                      {req.error && (
                        <div className="text-xs text-red-600 mt-1">{req.error}</div>
                      )}
                    </div>
                  );
                })}
              </TabsContent>

              <TabsContent value="console" className="p-4 space-y-2">
                {contextData.console.logs.map((log, idx) => {
                  const isActive = log.timestamp <= currentTime;

                  return (
                    <div
                      key={idx}
                      className={cn(
                        "p-3 rounded-lg border text-sm cursor-pointer transition-all",
                        log.level === 'error' ? "border-red-200 bg-red-50" :
                        log.level === 'warn' ? "border-yellow-200 bg-yellow-50" :
                        "border-gray-200",
                        isActive && "ring-2 ring-blue-500"
                      )}
                      onClick={() => handleSeek(log.timestamp)}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        <Badge
                          variant={log.level === 'error' ? 'destructive' :
                            log.level === 'warn' ? 'warning' : 'secondary'}
                          className="text-xs"
                        >
                          {log.level}
                        </Badge>
                        <span className="text-xs text-gray-500">
                          {format(log.timestamp, 'mm:ss.SSS')}
                        </span>
                      </div>
                      <div className="text-xs font-mono">{log.message}</div>
                      {log.stack && (
                        <details className="mt-1">
                          <summary className="text-xs text-gray-500 cursor-pointer">
                            Stack trace
                          </summary>
                          <pre className="text-xs text-gray-600 mt-1 overflow-x-auto">
                            {log.stack}
                          </pre>
                        </details>
                      )}
                    </div>
                  );
                })}
              </TabsContent>

              <TabsContent value="dom" className="p-4">
                {contextData.dom.currentSnapshot && (
                  <div className="space-y-4">
                    <div className="text-sm font-medium">
                      {contextData.dom.currentSnapshot.description}
                    </div>
                    <pre className="text-xs bg-gray-100 p-3 rounded overflow-x-auto">
                      <code>{contextData.dom.currentSnapshot.html}</code>
                    </pre>
                  </div>
                )}
              </TabsContent>
            </ScrollArea>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
