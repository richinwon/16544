import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';
import { filterOptionsByKoreanSearch } from '../utils/countryCityData';

interface SearchableSelectProps {
  value: string;
  onChange: (val: string) => void;
  options: string[];
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  className?: string;
  buttonClassName?: string;
  dropdownAlign?: 'left' | 'right';
}

export const SearchableSelect: React.FC<SearchableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = '입력·선택',
  className = '',
  buttonClassName = '',
  dropdownAlign = 'left',
}) => {
  const [isOpen, setIsOpen] = useState(false);
  // 포커스 직후 기존 값이 있을 때 전체 후보를 먼저 보여주고, 타이핑을 시작하면 점진 필터링
  const [hasTypedSinceFocus, setHasTypedSinceFocus] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setHasTypedSinceFocus(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, [isOpen]);

  const filterQuery = hasTypedSinceFocus ? value : '';
  const filteredOptions = filterOptionsByKoreanSearch(options, filterQuery);
  const trimmedValue = value.trim();
  const hasExactMatch = options.some((opt) => opt === trimmedValue);

  const handleSelectOption = (opt: string) => {
    onChange(opt);
    setIsOpen(false);
    setHasTypedSinceFocus(false);
  };

  return (
    <div ref={containerRef} className={`relative w-full min-w-0 ${className}`}>
      <div className="relative flex items-center w-full min-w-0">
        <input
          ref={inputRef}
          type="text"
          value={value}
          onFocus={() => {
            setIsOpen(true);
            setHasTypedSinceFocus(false);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            onChange(nextVal);
            setIsOpen(true);
            setHasTypedSinceFocus(nextVal.length > 0);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' || e.key === 'Enter') {
              if (e.key === 'Enter') {
                e.preventDefault();
              }
              setIsOpen(false);
              setHasTypedSinceFocus(false);
              inputRef.current?.blur();
            }
          }}
          placeholder={placeholder}
          autoComplete="off"
          className={`w-full pl-2 pr-6 py-1.5 rounded-xl bg-white/75 hover:bg-white/90 focus:bg-white dark:bg-gray-800/75 dark:hover:bg-gray-800/90 dark:focus:bg-gray-800 backdrop-blur-sm font-bold text-xs text-gray-800 dark:text-white placeholder:text-gray-400 dark:placeholder:text-gray-500 placeholder:font-normal border border-gray-200/80 dark:border-gray-700/80 shadow-xs focus:outline-none focus:ring-1 focus:ring-blue-500 transition-colors min-w-0 ${buttonClassName}`}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="목록 열기"
          onMouseDown={(e) => {
            e.preventDefault();
            if (isOpen) {
              setIsOpen(false);
              setHasTypedSinceFocus(false);
            } else {
              setIsOpen(true);
              setHasTypedSinceFocus(false);
              inputRef.current?.focus();
            }
          }}
          className="absolute right-1.5 p-0.5 text-gray-500 hover:text-gray-700 dark:hover:text-gray-300 flex items-center justify-center"
        >
          <ChevronDown
            className={`w-3.5 h-3.5 shrink-0 transition-transform duration-200 ${
              isOpen ? 'rotate-180' : ''
            }`}
          />
        </button>
      </div>

      {isOpen && (
        <div
          className={`absolute ${
            dropdownAlign === 'right' ? 'right-0' : 'left-0'
          } top-full mt-1 z-[91] w-full min-w-[148px] bg-white/95 dark:bg-gray-800/95 backdrop-blur-md rounded-2xl shadow-2xl border border-gray-200/80 dark:border-gray-700/80 p-1.5 animate-in fade-in zoom-in-95 duration-150`}
        >
          <div
            className="max-h-[195px] overflow-y-auto overscroll-contain space-y-0.5 scrollbar-thin touch-pan-y"
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {filteredOptions.map((opt) => {
              const isSelected = opt === value;
              return (
                <button
                  key={opt}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    handleSelectOption(opt);
                  }}
                  className={`w-full flex items-center justify-between px-2 py-1.5 rounded-xl text-xs font-semibold transition-all text-left ${
                    isSelected
                      ? 'bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400 font-bold'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700/60'
                  }`}
                >
                  <span className="truncate">{opt}</span>
                  {isSelected && (
                    <Check className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0 ml-1" />
                  )}
                </button>
              );
            })}

            {trimmedValue && !hasExactMatch && (
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelectOption(trimmedValue);
                }}
                className="w-full flex items-center justify-between px-2 py-1.5 rounded-xl text-xs font-semibold text-blue-600 dark:text-blue-400 bg-blue-50/60 dark:bg-blue-950/40 hover:bg-blue-100/70 dark:hover:bg-blue-950/70 transition-all text-left"
              >
                <span className="truncate">&ldquo;{trimmedValue}&rdquo; 직접 사용</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
