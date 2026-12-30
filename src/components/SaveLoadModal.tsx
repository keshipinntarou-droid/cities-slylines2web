// === [MODULE: UI & Overlay] ===
// データ保存・読み込み・JSONインポート/エクスポート・単一HTMLファイル出力モーダル

import React, { useRef, useState } from 'react';
import { CitySaveData } from '../engine/types';
import { generateStandaloneSingleHtml } from '../utils/standaloneHtmlExporter';

interface SaveLoadModalProps {
  open: boolean;
  isSoftwareGl: boolean;
  getSaveData: () => CitySaveData;
  onImportSaveData: (data: CitySaveData) => { ok: boolean; error?: string };
  onResetCity: () => void;
  onSaveLocal: () => void;
  onLoadLocal: () => boolean;
  hasLocalSave: boolean;
  onClose: () => void;
}

export const SaveLoadModal: React.FC<SaveLoadModalProps> = ({
  open,
  isSoftwareGl,
  getSaveData,
  onImportSaveData,
  onResetCity,
  onSaveLocal,
  onLoadLocal,
  hasLocalSave,
  onClose,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [jsonText, setJsonText] = useState('');

  if (!open) return null;

  const handleExportJson = () => {
    const data = getSaveData();
    const json = JSON.stringify(data, null, 2);
    setJsonText(json);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cs2-city-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback('JSONファイルをエクスポートしました');
  };

  const handleExportSingleHtml = () => {
    const data = getSaveData();
    const html = generateStandaloneSingleHtml(data);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cs2-standalone-phase1-2.html`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback('自己完結型の単一HTMLファイルをエクスポートしました');
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as CitySaveData;
        const res = onImportSaveData(parsed);
        setFeedback(res.ok ? 'JSONデータを読み込みました' : res.error || '読み込み失敗');
      } catch {
        setFeedback('JSONの解析に失敗しました');
      }
    };
    reader.readAsText(file);
  };

  const handleImportText = () => {
    if (!jsonText.trim()) {
      setFeedback('JSONテキストを入力してください');
      return;
    }
    try {
      const parsed = JSON.parse(jsonText) as CitySaveData;
      const res = onImportSaveData(parsed);
      setFeedback(res.ok ? 'JSONテキストから都市を復元しました' : res.error || '読み込み失敗');
    } catch {
      setFeedback('JSON構文エラーです');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="都市データ保存・インポート・エクスポート"
    >
      <div
        className={`cs2-panel ${isSoftwareGl ? '' : 'gpu-blur'} w-full max-w-xl rounded-xl p-5 shadow-2xl text-slate-100`}
      >
        <div className="flex items-center justify-between pb-3 border-b border-white/10">
          <h2 className="text-base font-semibold">データ保存・インポート・エクスポート</h2>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs rounded-md bg-white/10 hover:bg-white/15 cursor-pointer"
          >
            閉じる
          </button>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => {
              onSaveLocal();
              setFeedback('ブラウザのローカルストレージへ保存しました');
            }}
            className="px-3 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium cursor-pointer"
          >
            ローカル保存 (LocalStorage)
          </button>
          <button
            type="button"
            disabled={!hasLocalSave}
            onClick={() => {
              const ok = onLoadLocal();
              setFeedback(ok ? 'ローカル保存データを復元しました' : '保存データが見つかりません');
            }}
            className="px-3 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 disabled:opacity-40 cursor-pointer"
          >
            ローカル読込
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            className="px-3 py-2.5 rounded-lg bg-emerald-600/80 hover:bg-emerald-500 text-white font-medium cursor-pointer"
          >
            JSONエクスポート
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="px-3 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 cursor-pointer"
          >
            JSONファイル読込
          </button>
          <button
            type="button"
            onClick={handleExportSingleHtml}
            className="px-3 py-2.5 rounded-lg bg-indigo-600/80 hover:bg-indigo-500 text-white font-medium cursor-pointer"
          >
            単一HTML出力 (.html)
          </button>
          <button
            type="button"
            onClick={() => {
              onResetCity();
              setFeedback('新規都市（初期2車線道路のみ解放）へリセットしました');
            }}
            className="px-3 py-2.5 rounded-lg bg-rose-600/70 hover:bg-rose-500 text-white cursor-pointer"
          >
            都市をリセット
          </button>
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleImportFile}
        />

        <div className="mt-4">
          <label htmlFor="json-paste-area" className="block text-xs text-slate-300 mb-1.5">
            JSON直接貼り付けインポート / 確認
          </label>
          <textarea
            id="json-paste-area"
            value={jsonText}
            onChange={(e) => setJsonText(e.target.value)}
            placeholder='{"version": 2, "nodes": [...], "segments": [...]}'
            rows={5}
            className="w-full rounded-lg bg-slate-900/85 border border-white/15 p-2.5 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-sky-400"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-xs text-sky-300">{feedback || ''}</span>
            <button
              type="button"
              onClick={handleImportText}
              className="px-3 py-1.5 text-xs rounded-md bg-white/10 hover:bg-white/15 cursor-pointer"
            >
              テキストから読込
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
