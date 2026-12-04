import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../context/AppContext';
import { useScrollLock } from '../utils/useScrollLock';
import { ChevronDown, Check, Folder, Trash2 } from 'lucide-react';

interface FolderSelectProps {
  className?: string;
  showIcon?: boolean;
  theme?: 'blue' | 'emerald' | 'purple';
  useYellowFolderIcon?: boolean;
  fitLongLabel?: boolean;
}

export const FolderSelect: React.FC<FolderSelectProps> = ({
  className = '',
  showIcon = true,
  theme = 'blue',
  useYellowFolderIcon = false,
  fitLongLabel = true,
}) => {
  const { folders, selectedFolder, setSelectedFolder, deleteFolder } = useApp();
  const [isOpen, setIsOpen] = useState(false);
  const [folderToDelete, setFolderToDelete] = useState<string | null>(null);

  useScrollLock(isOpen || !!folderToDelete);

  if (folders.length === 0) return null;

  const iconColorClass =
    theme === 'emerald'
      ? 'text-emerald-600 dark:text-emerald-400'
      : theme === 'purple'
      ? 'text-[#724bb7] dark:text-[#b79cf0]'
      : 'text-blue-600 dark:text-blue-400';

  const selectedItemClass =
    theme === 'emerald'
      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/60 dark:text-emerald-400 font-bold'
      : theme === 'purple'
      ? 'bg-[#f1ecfc] text-[#6741ac] dark:bg-[#332652] dark:text-[#c9b3f9] font-bold'
      : 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 font-bold';

  const labelLen = (selectedFolder || '').length;
  const buttonFontClass = fitLongLabel
    ? labelLen > 17
      ? 'text-[9px] tracking-tighter'
      : labelLen > 14
      ? 'text-[10px] tracking-tighter'
      : labelLen > 11
      ? 'text-[11px] tracking-tight'
      : 'text-xs'
    : 'text-xs';

  return (
    <div className={`relative inline-flex items-center min-w-0 ${className}`}>
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className={`max-w-full min-w-0 ${
          fitLongLabel ? 'px-2 py-1.5 gap-1' : 'px-2.5 py-1.5 gap-1.5'
        } rounded-xl bg-white/75 hover:bg-white/90 dark:bg-gray-800/75 dark:hover:bg-gray-800/90 backdrop-blur-sm font-bold ${buttonFontClass} text-gray-800 dark:text-white flex items-center justify-between border border-gray-200/80 dark:border-gray-700/80 shadow-xs transition-colors`}
      >
        <div className={`flex items-center ${fitLongLabel ? 'gap-1' : 'gap-1.5'} min-w-0`}>
          {showIcon &&
            (useYellowFolderIcon ? (
              <span className="text-[13px] leading-none shrink-0" aria-hidden="true">
                📁
              </span>
            ) : (
              <Folder className={`w-3.5 h-3.5 ${iconColorClass} shrink-0`} />
            ))}
          <span className={fitLongLabel ? 'truncate max-w-full whitespace-nowrap' : 'truncate max-w-[130px] sm:max-w-[160px]'}>
            {selectedFolder}
          </span>
        </div>
        <ChevronDown className={`w-3.5 h-3.5 text-gray-500 flex-shrink-0 transition-transform duration-200 ${isOpen ? 'rotate-180' : ''}`} />
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-[100]"
            onClick={() => setIsOpen(false)}
            onTouchMove={(e) => e.preventDefault()}
            onWheel={(e) => e.preventDefault()}
          />
          <div className="absolute left-0 top-10 z-[101] min-w-[170px] max-w-[240px] max-h-[220px] overflow-y-auto overscroll-contain bg-white/90 dark:bg-gray-800/90 backdrop-blur-md rounded-2xl shadow-2xl border border-gray-200/80 dark:border-gray-700/80 p-1 space-y-0.5 animate-in fade-in zoom-in-95 duration-150 scrollbar-thin">
            {folders.map((folder) => {
              const isSelected = folder === selectedFolder;
              return (
                <div
                  key={folder}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSelectedFolder(folder);
                    setIsOpen(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedFolder(folder);
                      setIsOpen(false);
                    }
                  }}
                  className={`w-full flex items-center justify-between px-1.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                    isSelected
                      ? selectedItemClass
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                  }`}
                >
                  <div className="flex items-center gap-1 min-w-0 flex-1 mr-1">
                    {useYellowFolderIcon ? (
                      <span className="text-[13px] leading-none shrink-0" aria-hidden="true">
                        📁
                      </span>
                    ) : (
                      <Folder className={`w-3.5 h-3.5 shrink-0 ${isSelected ? iconColorClass : 'text-gray-400'}`} />
                    )}
                    <span className="truncate">{folder}</span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    {isSelected && <Check className={`w-3.5 h-3.5 ${iconColorClass} flex-shrink-0`} />}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setFolderToDelete(folder);
                      }}
                      title="폴더 삭제"
                      aria-label={`${folder} 폴더 삭제`}
                      className="p-1 rounded-lg text-gray-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {folderToDelete &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overscroll-contain"
            onClick={() => setFolderToDelete(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-gray-800 rounded-3xl w-full max-w-xs p-5 shadow-2xl border border-gray-100 dark:border-gray-700 animate-in fade-in zoom-in-95 text-center space-y-4"
            >
              <div className="w-11 h-11 rounded-2xl bg-rose-50 dark:bg-rose-950/50 text-rose-500 flex items-center justify-center mx-auto">
                <Trash2 className="w-5 h-5" />
              </div>
              <p className="text-sm font-bold text-gray-900 dark:text-white leading-relaxed break-keep">
                '{folderToDelete}' 폴더와 영수증 내역을 삭제할까요?
              </p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setFolderToDelete(null)}
                  className="flex-1 py-2.5 rounded-2xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-gray-700 dark:text-gray-200 font-bold text-xs transition-colors"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = folderToDelete;
                    setFolderToDelete(null);
                    setIsOpen(false);
                    deleteFolder(target);
                  }}
                  className="flex-1 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-sm transition-colors"
                >
                  확인
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
