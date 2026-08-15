import { useEffect } from 'react';
import { useFlow } from './store.js';
import { Sidebar } from './components/Sidebar.js';
import { Verdict } from './components/Verdict.js';
import { Turns } from './components/Turns.js';
import { Chat } from './components/Chat.js';
import { MapView } from './components/MapView.js';
import { Advanced } from './components/Advanced.js';

export function App() {
  const init = useFlow((state) => state.init);
  const sessions = useFlow((state) => state.sessions);
  const view = useFlow((state) => state.view);
  const loading = useFlow((state) => state.loading);
  const error = useFlow((state) => state.error);
  const lens = useFlow((state) => state.lens);

  useEffect(() => {
    init();
  }, [init]);

  return (
    <div className="flex h-full">
      <Sidebar />

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {error ? (
          <Notice title="Cannot reach the Debrief server" detail={error} />
        ) : loading ? (
          <Notice title="Looking for sessions…" />
        ) : sessions.length === 0 ? (
          <Notice
            title="No Claude Code sessions found"
            detail="Run Claude Code once in any project, then come back — transcripts live in ~/.claude/projects."
          />
        ) : !view ? (
          <Notice title="Loading session…" />
        ) : lens === 'chat' ? (
          <>
            <Verdict view={view} />
            <Chat view={view} />
          </>
        ) : lens === 'map' ? (
          <>
            <Verdict view={view} />
            <MapView view={view} />
          </>
        ) : lens === 'advanced' ? (
          <>
            <Verdict view={view} />
            <Advanced view={view} />
          </>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto">
            <Verdict view={view} />
            {/* One column on purpose: a side rail of files and issues asks the
                eye to do two jobs at once. Changed files live inside chapters;
                open problems open themselves. */}
            <div className="mx-auto max-w-[860px] px-8 pt-5 pb-20">
              <Turns view={view} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

function Notice({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="flex h-full items-center justify-center px-8">
      <div className="max-w-md text-center">
        <p className="text-sm text-ink-body">{title}</p>
        {detail ? <p className="mt-2 text-xs leading-relaxed text-ink-soft">{detail}</p> : null}
      </div>
    </div>
  );
}
