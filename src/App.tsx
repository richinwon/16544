import React from 'react';
import { useApp } from './context/AppContext';
import { Screen0Register } from './components/Screen0Register';
import { Screen1Dashboard } from './components/Screen1Dashboard';
import { Screen2Camera } from './components/Screen2Camera';
import { Screen3List } from './components/Screen3List';
import { Screen4Report } from './components/Screen4Report';
import { Screen5Guide } from './components/Screen5Guide';
import { Screen6Calculator } from './components/Screen6Calculator';
import { BottomNavigation } from './components/BottomNavigation';

export const MainApp: React.FC = () => {
  const { currentScreen, setCurrentScreen, isRegistered, exitToastVisible } = useApp();

  // 공유된 면세 리포트 링크(?view=report)로 진입한 경우 즉시 리포트 카드 화면을 렌더링
  const isSharedReportView =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'report';

  const renderScreen = () => {
    if (isSharedReportView) {
      return <Screen4Report />;
    }

    if (!isRegistered || currentScreen === 0) {
      return <Screen0Register />;
    }

    switch (currentScreen) {
      case 1:
        return <Screen1Dashboard />;
      case 2:
        return <Screen2Camera />;
      case 3:
        return <Screen3List />;
      case 4:
        return <Screen4Report />;
      case 5:
        return <Screen5Guide />;
      case 6:
        return <Screen6Calculator />;
      default:
        return <Screen1Dashboard />;
    }
  };

  return (
    <div className="fixed inset-0 h-full max-h-full overflow-hidden bg-slate-100 dark:bg-slate-950 flex justify-center text-gray-900 dark:text-gray-100 transition-colors">
      {/* 480px width mobile wrapper container */}
      <div className="w-full max-w-[480px] h-full max-h-full overflow-hidden bg-slate-50 dark:bg-gray-900 shadow-2xl relative flex flex-col justify-between">
        {/* 상단 고정 틀 및 브랜드 로고 (전체 바탕색과 자연스럽게 통일, 테두리선 제거 + 휴대폰 상태표시줄 최상단 노출) */}
        <header
          className="shrink-0 z-40 bg-slate-50/95 dark:bg-gray-900/95 backdrop-blur-md px-3.5 flex items-center justify-between"
          style={{
            paddingTop: 'calc(env(safe-area-inset-top, 0px) + 2px)',
            paddingBottom: '0px',
          }}
        >
          <button
            type="button"
            onClick={() => {
              if (isRegistered && !isSharedReportView) {
                setCurrentScreen(1);
              }
            }}
            className="flex items-center gap-1 group focus:outline-none"
          >
            <img
              src="/logo-travel-tax.png"
              alt="여행비서 로고"
              className="w-8 h-8 object-contain logo-plane-float group-active:scale-95 transition-transform"
            />
            <span className="text-[16px] font-black tracking-tight bg-gradient-to-r from-blue-700 via-indigo-600 to-violet-600 dark:from-blue-400 dark:via-indigo-300 dark:to-violet-300 bg-clip-text text-transparent">
              여행비서
            </span>
          </button>
        </header>

        <main
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
          style={{
            paddingBottom: 'calc(76px + env(safe-area-inset-bottom, 0px))',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {renderScreen()}
        </main>
        {exitToastVisible && (
          <div
            role="status"
            aria-live="polite"
            className="fixed left-1/2 -translate-x-1/2 z-[120] px-4 py-2.5 rounded-full bg-gray-900/90 dark:bg-gray-800/95 text-white text-xs font-bold shadow-xl backdrop-blur-sm whitespace-nowrap animate-in fade-in slide-in-from-bottom-2 duration-150 pointer-events-none"
            style={{ bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))' }}
          >
            뒤로가기를 한 번 더 누르면 종료됩니다
          </div>
        )}
        <BottomNavigation />
      </div>
    </div>
  );
};

export default MainApp;
