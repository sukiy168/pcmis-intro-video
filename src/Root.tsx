import "./index.css";
import {Composition} from "remotion";
import {ClonedFullVideo, FullVideo, ShortVideo} from "./Composition";
import {fullSegments, shortSegments, totalSeconds} from "./videoData";

const fps = 30;

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="PCMIS-Full"
        component={FullVideo}
        durationInFrames={totalSeconds(fullSegments) * fps}
        fps={fps}
        width={1600}
        height={900}
      />
      <Composition
        id="PCMIS-Full-Cloned"
        component={ClonedFullVideo}
        durationInFrames={totalSeconds(fullSegments) * fps}
        fps={fps}
        width={1600}
        height={900}
      />
      <Composition
        id="PCMIS-Short"
        component={ShortVideo}
        durationInFrames={totalSeconds(shortSegments) * fps}
        fps={fps}
        width={1600}
        height={900}
      />
    </>
  );
};
