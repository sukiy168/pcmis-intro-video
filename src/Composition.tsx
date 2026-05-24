import {
  AbsoluteFill,
  Audio,
  Img,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {fullSegments, shortSegments, type Segment} from "./videoData";

type VideoKind = "full" | "short";
type AudioFormat = "m4a" | "mp3";

const pad = (num: number) => String(num).padStart(2, "0");

const segmentStartFrame = (segments: Segment[], index: number, fps: number) =>
  segments.slice(0, index).reduce((sum, segment) => sum + segment.duration * fps, 0);

const useSegmentTiming = (durationInFrames: number) => {
  const frame = useCurrentFrame();
  const fadeIn = interpolate(frame, [0, 18], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const fadeOut = interpolate(frame, [durationInFrames - 18, durationInFrames], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const opacity = Math.min(fadeIn, fadeOut);
  const scale = interpolate(frame, [0, durationInFrames], [1.015, 1.055], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const captionY = interpolate(frame, [0, 24], [34, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return {frame, opacity, scale, captionY};
};

const SegmentScene: React.FC<{
  segment: Segment;
  index: number;
  total: number;
  kind: VideoKind;
  audioFolder: string;
  audioFormat: AudioFormat;
  durationInFrames: number;
}> = ({segment, index, total, kind, audioFolder, audioFormat, durationInFrames}) => {
  const {frame, opacity, scale, captionY} = useSegmentTiming(durationInFrames);
  const audioName = `${kind}_${pad(index + 1)}.${audioFormat}`;
  const highlightOpacity = interpolate(frame, [20, 42], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  return (
    <AbsoluteFill style={{backgroundColor: "#f5f7f9", opacity}}>
      <Audio src={staticFile(`${audioFolder}/${audioName}`)} volume={0.92} />
      <Img
        src={staticFile(`slides/slide_${pad(segment.slide)}.png`)}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          objectFit: "cover",
          transform: `scale(${scale})`,
          filter: "contrast(1.02) saturate(1.02)",
        }}
      />
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "linear-gradient(180deg, rgba(0,0,0,0.20) 0%, rgba(0,0,0,0.03) 22%, rgba(0,0,0,0.00) 58%, rgba(0,0,0,0.42) 100%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 28,
          left: 34,
          display: "flex",
          alignItems: "center",
          gap: 14,
          color: "white",
          fontFamily: '"Noto Sans TC", "PingFang TC", Arial, sans-serif',
          textShadow: "0 2px 8px rgba(0,0,0,0.35)",
        }}
      >
        <div
          style={{
            width: 46,
            height: 46,
            borderRadius: 6,
            background: "#0087b5",
            display: "grid",
            placeItems: "center",
            fontSize: 19,
            fontWeight: 800,
          }}
        >
          {pad(index + 1)}
        </div>
        <div>
          <div style={{fontSize: 18, fontWeight: 700, letterSpacing: 0}}>P(C)MIS 觀念說明</div>
          <div style={{fontSize: 30, fontWeight: 800, lineHeight: 1.1}}>{segment.title}</div>
        </div>
      </div>
      <div
        style={{
          position: "absolute",
          right: 34,
          top: 34,
          padding: "13px 18px",
          borderRadius: 6,
          background: "rgba(0, 135, 181, 0.88)",
          color: "white",
          maxWidth: 470,
          fontFamily: '"Noto Sans TC", "PingFang TC", Arial, sans-serif',
          fontSize: 22,
          fontWeight: 800,
          lineHeight: 1.28,
          opacity: highlightOpacity,
          boxShadow: "0 10px 26px rgba(0,0,0,0.18)",
        }}
      >
        {segment.highlight}
      </div>
      <div
        style={{
          position: "absolute",
          left: 36,
          right: 36,
          bottom: 34,
          transform: `translateY(${captionY}px)`,
          fontFamily: '"Noto Sans TC", "PingFang TC", Arial, sans-serif',
        }}
      >
        <div
          style={{
            display: "inline-block",
            padding: "13px 20px",
            borderRadius: 6,
            background: "rgba(17, 31, 43, 0.86)",
            color: "white",
            fontSize: 28,
            fontWeight: 800,
            lineHeight: 1.32,
            maxWidth: 1120,
            boxShadow: "0 12px 30px rgba(0,0,0,0.22)",
          }}
        >
          {segment.caption}
        </div>
        <div
          style={{
            marginTop: 14,
            height: 6,
            width: "100%",
            background: "rgba(255,255,255,0.42)",
            borderRadius: 999,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${((index + frame / durationInFrames) / total) * 100}%`,
              height: "100%",
              background: "#00a6d6",
            }}
          />
        </div>
      </div>
    </AbsoluteFill>
  );
};

const TimelineVideo: React.FC<{
  kind: VideoKind;
  audioFolder?: string;
  audioFormat?: AudioFormat;
}> = ({kind, audioFolder = "audio", audioFormat = "m4a"}) => {
  const segments = kind === "full" ? fullSegments : shortSegments;
  const {fps} = useVideoConfig();

  return (
    <AbsoluteFill style={{backgroundColor: "#f5f7f9"}}>
      {kind === "full" ? <Audio src={staticFile("audio/bgm_full.wav")} volume={0.032} /> : null}
      {segments.map((segment, index) => {
        const from = segmentStartFrame(segments, index, fps);
        const durationInFrames = Math.round(segment.duration * fps);
        return (
          <Sequence
            key={`${kind}-${segment.title}`}
            from={from}
            durationInFrames={durationInFrames}
            premountFor={fps}
          >
            <SegmentScene
              segment={segment}
              index={index}
              total={segments.length}
              kind={kind}
              audioFolder={audioFolder}
              audioFormat={audioFormat}
              durationInFrames={durationInFrames}
            />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};

export const FullVideo = () => <TimelineVideo kind="full" />;

export const ClonedFullVideo = () => (
  <TimelineVideo kind="full" audioFolder="audio_cloned" audioFormat="mp3" />
);

export const ShortVideo = () => <TimelineVideo kind="short" />;
