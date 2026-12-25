"use client";

import { useCallback, useEffect, useState } from "react";
import { ResultScreen } from "@/components/ResultScreen";
import { MapScreen, type RepoMapData } from "@/components/MapScreen";
import { RepoStart } from "@/components/RepoStart";
import { PasteStart, firstDraft, type PythonState } from "@/components/StartScreen";
import { StartTabs, type StartTab } from "@/components/StartTabs";
import { VivaScreen } from "@/components/VivaScreen";
import { writeReport } from "@/lib/ask";
import { getEngine } from "@/lib/engine";
import { errorText, type Attempt, type Heatmap, type Report, type Viva } from "@/lib/viva";

type Stage =
  | { name: "start" }
  | { name: "map"; map: RepoMapData }
  | { name: "viva"; viva: Viva; round: number }
  | { name: "result"; viva: Viva; round: number; attempts: Attempt[]; heat: Heatmap; report?: Report | null };

export default function Page() {
  const [stage, setStage] = useState<Stage>({ name: "start" });
  const [tab, setTab] = useState<StartTab>("repo");
  const [draft, setDraft] = useState(firstDraft);
  const [python, setPython] = useState<PythonState>("loading");
  const [pythonError, setPythonError] = useState("");

  const connect = useCallback(() => {
    getEngine().start().then(
      () => setPython("ready"),
      (e: unknown) => {
        setPythonError(errorText(e));
        setPython("failed");
      },
    );
  }, []);
  useEffect(connect, [connect]);

  async function finish(viva: Viva, round: number, attempts: Attempt[], heat: Heatmap) {
    setStage({ name: "result", viva, round, attempts, heat });
    const report = await writeReport(viva.source, attempts);
    // Only if this same result is still on screen.
    setStage((now) => (now.name === "result" && now.attempts === attempts ? { ...now, report } : now));
  }

  if (stage.name === "map") return <MapScreen map={stage.map} onNewRepo={() => setStage({ name: "start" })} />;
  if (stage.name === "viva")
    return (
      <VivaScreen
        key={stage.round}
        viva={stage.viva}
        onFinish={(attempts, heat) => void finish(stage.viva, stage.round, attempts, heat)}
      />
    );
  if (stage.name === "result")
    return (
      <ResultScreen
        {...stage}
        onRetry={() => setStage({ name: "viva", viva: stage.viva, round: stage.round + 1 })}
        onNewCode={() => setStage({ name: "start" })}
      />
    );
  return (
    <StartTabs
      tab={tab}
      onTab={setTab}
      repo={<RepoStart onMap={(map) => setStage({ name: "map", map })} />}
      paste={
        <PasteStart
          draft={draft}
          onDraft={setDraft}
          python={python}
          pythonError={pythonError}
          onLoadPython={() => {
            setPython("loading");
            connect();
          }}
          onStart={(viva) => setStage({ name: "viva", viva, round: 0 })}
        />
      }
    />
  );
}
