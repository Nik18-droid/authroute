import { useCallback, useEffect, useState } from 'react';
import { GuidePage } from './components/GuidePage';
import { SearchPage } from './components/SearchPage';
import { TopBar } from './components/TopBar';

function parseGuideIdFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/g\/([a-z0-9][a-z0-9-]{1,72})\/?$/i);
  return match ? match[1] : null;
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() => window.location.pathname);
  const [shareUrl, setShareUrl] = useState<string | undefined>(undefined);
  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setPathname(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback((nextPath: string) => {
    if (nextPath !== window.location.pathname + window.location.search) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath.split('?')[0]);
    setCopiedShare(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const handleOpenGuide = useCallback(
    (guideId: string) => {
      navigate(`/g/${guideId}`);
    },
    [navigate]
  );

  const handleCopyShare = useCallback(async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 2000);
    } catch {
      // Clipboard write unavailable in restricted context
    }
  }, [shareUrl]);

  const guideId = parseGuideIdFromPath(pathname);

  useEffect(() => {
    if (!guideId) {
      setShareUrl(undefined);
    }
  }, [guideId]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <TopBar
        currentPath={pathname}
        onNavigate={navigate}
        shareUrl={guideId ? shareUrl : undefined}
        copiedShare={copiedShare}
        onCopyShare={guideId ? handleCopyShare : undefined}
      />

      <div className="flex-1">
        {guideId ? (
          <GuidePage
            guideId={guideId}
            onNavigateHome={() => navigate('/')}
            onShareReady={setShareUrl}
            copiedShare={copiedShare}
            onCopyShare={handleCopyShare}
          />
        ) : (
          <SearchPage onOpenGuide={handleOpenGuide} />
        )}
      </div>

      <footer className="mt-16 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-5 text-xs text-slate-500">
          <span>
            AuthRoute — Evidence-backed OAuth integration guidance for AI agent builders
          </span>
          <a
            href="https://docs.composio.dev/toolkits/managed-auth"
            target="_blank"
            rel="noopener noreferrer"
            className="text-slate-600 hover:text-blue-700 hover:underline"
          >
            Composio Managed OAuth Directory
          </a>
        </div>
      </footer>
    </div>
  );
}
