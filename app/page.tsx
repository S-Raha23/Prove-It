"use client";

import { useCallback, useEffect, useState } from "react";
import { ResultScreen } from "@/components/ResultScreen";
import { Home } from "@/components/Logo";
import { MapScreen } from "@/components/MapScreen";
import { PageScreen } from "@/components/PageScreen";
import { PageStart } from "@/components/PageStart";
import { RepoResult } from "@/components/RepoResult";
import { RepoStart } from "@/components/RepoStart";
import { RepoViva } from "@/components/RepoViva";
import { PasteStart, firstDraft, type PythonState } from "@/components/StartScreen";
import { StartTabs, type StartTab } from "@/components/StartTabs";
import { VivaScreen } from "@/components/VivaScreen";
import { writeRepoReport, writeReport } from "@/lib/ask";
import { getEngine } from "@/lib/engine";
import { preparePage, prepareQuestions, type Prepared, type VivaMap } from "@/lib/prepare";
import type { RepoAnswer, RepoReport } from "@/lib/questions";
import { errorText, type Attempt, type Heatmap, type Report, type Viva } from "@/lib/viva";

type Stage =
  | { name: "start" }
  | { name: "map"; map: VivaMap; prepared?: Prepared }
  | { name: "repo-viva"; map: VivaMap; prepared: Prepared; round: number }
  | { name: "repo-result"; map: VivaMap; prepared: Prepared; round: number; answers: RepoAnswer[]; report?: RepoReport | null }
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
    // Not if they went home while this was being prepared.
    setStage((now) => (now.name === "viva" && now.viva === viva ? { name: "result", viva, round, attempts, heat } : now));
    const report = await writeReport(viva.source, attempts);
    // Only if this same result is still on screen.
    setStage((now) => (now.name === "result" && now.attempts === attempts ? { ...now, report } : now));
  }

  /** Questions are written while the student looks at the map. */
  async function openMap(map: VivaMap) {
    if (map.saved) return setStage({ name: "map", map, prepared: { questions: map.saved.questions, usedAi: true } });
    setStage({ name: "map", map });
    const prepared = await ("page" in map ? preparePage(map) : prepareQuestions(map)).catch((): Prepared => ({ questions: [], usedAi: false }));
    setStage((now) => (now.name === "map" && now.map === map ? { ...now, prepared } : now));
  }

  async function finishRepo(map: VivaMap, prepared: Prepared, round: number, answers: RepoAnswer[]) {
    setStage((now) => (now.name === "repo-viva" && now.map === map ? { name: "repo-result", map, prepared, round, answers } : now));
    const report = await writeRepoReport(map.components, answers);
    setStage((now) => (now.name === "repo-result" && now.answers === answers ? { ...now, report } : now));
  }

  const toStart = () => setStage({ name: "start" });
  const goHome = useCallback(() => {
    setStage({ name: "start" });
    setTab("repo");
    window.scrollTo(0, 0);
  }, []);
  return <Home value={goHome}>{screen()}</Home>;

  function screen() {
  if (stage.name === "map") {
    const { map, prepared } = stage;
    const start = () => prepared && setStage({ name: "repo-viva", map, prepared, round: 0 });
    return "page" in map ? (
      <PageScreen map={map} prepared={prepared} onStart={start} onNewPage={toStart} />
    ) : (
      <MapScreen map={map} prepared={prepared} onStart={start} onNewRepo={toStart} />
    );
  }
  if (stage.name === "repo-viva") {
    const { map, prepared, round } = stage;
    return <RepoViva key={round} map={map} questions={prepared.questions} onFinish={(answers) => void finishRepo(map, prepared, round, answers)} />;
  }
  if (stage.name === "repo-result") {
    const { map, prepared, round, answers, report } = stage;
    return (
      <RepoResult
        map={map}
        answers={answers}
        report={report}
        onRetry={() => setStage({ name: "repo-viva", map, prepared, round: round + 1 })}
        onNewRepo={toStart}
      />
    );
  }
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
      repo={<RepoStart onMap={(map) => void openMap(map)} />}
      page={<PageStart onMap={(map) => void openMap(map)} />}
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
}
