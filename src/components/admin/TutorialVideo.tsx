import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";

// To change a tutorial, replace its YouTube video ID here.
const TUTORIAL_VIDEOS = {
  product: { youtubeId: "4vGHtkAdWwM", title: "How to Add a Product" },
  order: { youtubeId: "B2jlR3CkL4E", title: "How Orders Work" },
} as const;

type TutorialKey = keyof typeof TUTORIAL_VIDEOS;

/** Official-style YouTube logo: red badge with a white play triangle. */
export const YouTubeIcon = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#FF0000"
      d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"
    />
    <path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12z" />
  </svg>
);

interface TutorialPlayerProps {
  video: TutorialKey;
  autoPlay?: boolean;
}

const YOUTUBE_ORIGIN = "https://www.youtube.com";
const PLAYING = 1;
// Never keep the thumbnail over the player longer than this once it has loaded
// (e.g. the browser blocked autoplay, so the user must press play in the player).
const MAX_COVER_MS = 8000;

const TutorialPlayer = ({ video, autoPlay = false }: TutorialPlayerProps) => {
  const { youtubeId, title } = TUTORIAL_VIDEOS[video];
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [loaded, setLoaded] = useState(false);
  // YouTube's player is black while it loads, so the thumbnail covers it until it is ready.
  const [covered, setCovered] = useState(true);

  useEffect(() => {
    if (!covered) return;

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== YOUTUBE_ORIGIN || event.source !== iframeRef.current?.contentWindow) return;
      try {
        const { event: type, info } = JSON.parse(event.data);
        const state = type === "onStateChange" ? info : info?.playerState;
        const ready = !autoPlay && type === "onReady";
        if (ready || state === PLAYING || type === "onError" || type === "onAutoplayBlocked") {
          setCovered(false);
        }
      } catch {
        // Not a player message
      }
    };

    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [covered, autoPlay]);

  useEffect(() => {
    if (!loaded || !covered) return;

    // Ask the player to report its state; repeat until it answers.
    const listen = () =>
      iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ event: "listening", id: youtubeId }), YOUTUBE_ORIGIN);
    listen();
    const interval = setInterval(listen, 250);
    const timeout = setTimeout(() => setCovered(false), MAX_COVER_MS);
    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [loaded, covered, youtubeId]);

  const params = new URLSearchParams({ rel: "0", enablejsapi: "1", origin: window.location.origin });
  if (autoPlay) params.set("autoplay", "1");

  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-lg bg-muted">
      <iframe
        ref={iframeRef}
        className="h-full w-full border-0"
        src={`${YOUTUBE_ORIGIN}/embed/${youtubeId}?${params}`}
        title={title}
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        referrerPolicy="strict-origin-when-cross-origin"
        allowFullScreen
        onLoad={() => setLoaded(true)}
      />
      {covered && (
        <div className="absolute inset-0 flex items-center justify-center bg-muted" role="status" aria-label="Loading video">
          <img
            src={`https://i.ytimg.com/vi/${youtubeId}/sddefault.jpg`}
            alt=""
            className="absolute inset-0 h-full w-full object-cover"
          />
          <span className="relative rounded-full bg-background/90 p-3 shadow-lg">
            <Loader2 className="h-6 w-6 animate-spin text-primary" />
          </span>
        </div>
      )}
    </div>
  );
};

/** Inline player with its title, used on the Dashboard. */
export const TutorialVideo = ({ video }: { video: TutorialKey }) => (
  <div className="space-y-2">
    <TutorialPlayer video={video} />
    <p className="text-sm font-medium text-foreground">{TUTORIAL_VIDEOS[video].title}</p>
  </div>
);

interface WatchTutorialButtonProps {
  video: TutorialKey;
  size?: "default" | "sm";
  className?: string;
}

/** Button that plays the tutorial in a popup. Closing the popup stops the video. */
export const WatchTutorialButton = ({ video, size = "default", className }: WatchTutorialButtonProps) => (
  <Dialog>
    <DialogTrigger asChild>
      <Button type="button" variant="outline" size={size} className={className}>
        <YouTubeIcon className="!w-5 !h-5 mr-2" />
        Watch Tutorial
      </Button>
    </DialogTrigger>
    <DialogContent className="sm:max-w-3xl">
      <DialogHeader>
        <DialogTitle>{TUTORIAL_VIDEOS[video].title}</DialogTitle>
        <DialogDescription className="sr-only">Tutorial video</DialogDescription>
      </DialogHeader>
      <TutorialPlayer video={video} autoPlay />
    </DialogContent>
  </Dialog>
);
