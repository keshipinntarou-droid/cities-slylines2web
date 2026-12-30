// === [MODULE: UI & Overlay] ===
// キーバインド設定（リバインド対応）モーダル

import React, { useEffect, useState } from 'react';
import { DEFAULT_KEY_BINDINGS, KEY_BINDING_LABELS } from '../engine/progression';
import { KeyBindings } from '../engine/types';

interface KeybindModalProps {
  open: boolean;
  bindings: KeyBindings;
  isSoftwareGl: boolean;
  onChange: (next: KeyBindings) => void;
  onClose: () => void;
}

function formatKeyCode(code: string): string {
  return code
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace('Space', 'Space')
    .replace('Escape', 'Esc');
}

export const KeybindModal: React.FC<KeybindModalProps> = ({
  open,
  bindings,
  isSoftwareGl,
  onChange,
  onClose,
}) => {
  const [listeningKey, setListeningKey] = useState<keyof KeyBindings | null>(null);

  useEffect(() => {
    if (!open || !listeningKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onChange({
        ...bindings,
        [listeningKey]: e.code,
      });
      setListeningKey(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, listeningKey, bindings, onChange]);

  if (!open) return null;

  const entries = Object.keys(KEY_BINDING_LABELS) as Array<keyof KeyBindings>;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="操作キー設定"
    >
      <div
        className={`cs2-panel ${isSoftwareGl ? '' : 'gpu-blur'} w-full max-w-xl rounded-xl p-5 shadow-2xl text-slate-100`}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <h2 className="text-base font-semibold tracking-tight">操作キー設定（リバインド対応）</h2>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onChange({ ...DEFAULT_KEY_BINDINGS })}
              className="px-3 py-1.5 text-xs rounded-md bg-white/10 hover:bg-white/15 transition-colors cursor-pointer"
            >
              初期値に戻す
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 text-xs rounded-md bg-sky-600 hover:bg-sky-500 text-white transition-colors cursor-pointer"
            >
              閉じる
            </button>
          </div>
        </div>

        <p className="mt-3 text-xs text-slate-300">
          変更したい操作のキーボタンをクリックし、割り当てたいキーを押してください（マウス：中ドラッグで回転・ホイールでズーム・右ドラッグでチルト/パン・右クリックで1ステップ戻す）。
        </p>

        <div className="mt-3 max-h-[54vh] overflow-y-auto divide-y divide-white/10 pr-1">
          {entries.map((k) => {
            const isListening = listeningKey === k;
            return (
              <div key={k} className="flex items-center justify-between py-2 text-xs">
                <span className="text-slate-200">{KEY_BINDING_LABELS[k]}</span>
                <button
                  type="button"
                  onClick={() => setListeningKey(isListening ? null : k)}
                  aria-label={`${KEY_BINDING_LABELS[k]} のキーを変更`}
                  className={`min-w-24 px-3 py-1 rounded border text-center font-mono transition-colors cursor-pointer ${
                    isListening
                      ? 'bg-amber-500/25 border-amber-400 text-amber-200'
                      : 'bg-slate-800/80 border-white/15 text-sky-300 hover:border-sky-400'
                  }`}
                >
                  {isListening ? 'キー入力待ち...' : formatKeyCode(bindings[k])}
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
