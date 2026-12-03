import React, { useState } from 'react';
import { User } from '@supabase/supabase-js';
import {
  Bell,
  Check,
  Cloud,
  CloudDownload,
  CloudUpload,
  Copy,
  Smartphone,
  X,
} from 'lucide-react';
import { PulseQuantPayload, SupabaseConfig } from '../types/pulsequant';
import {
  buildMagicHashLink,
  getSupabaseClient,
  resolveWorkspaceId,
} from '../services/supabaseSync';
import {
  getRuntimePlatformLabel,
  triggerLocalAlert,
} from '../services/androidBridge';

interface SupabaseModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: SupabaseConfig;
  sbUser: User | null;
  onSaveConfig: (cfg: SupabaseConfig) => void;
  onSetUser: (user: User | null) => void;
  onPull: () => Promise<void>;
  onPush: () => Promise<void>;
  syncBusy: boolean;
  syncMessage: string | null;
}

export const SupabaseSyncModal: React.FC<SupabaseModalProps> = ({
  isOpen,
  onClose,
  config,
  sbUser,
  onSaveConfig,
  onSetUser,
  onPull,
  onPush,
  syncBusy,
  syncMessage,
}) => {
  const [draft, setDraft] = useState<SupabaseConfig>(config);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMsg, setAuthMsg] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  if (!isOpen) return null;

  const activeWorkspace = resolveWorkspaceId(draft, sbUser);
  const magicDeepLink = buildMagicHashLink(draft);

  const handleSave = () => {
    onSaveConfig(draft);
    setAuthMsg('Configuração salva localmente.');
  };

  const handleAuth = async (mode: 'login' | 'signup') => {
    setAuthMsg(null);
    onSaveConfig(draft);
    const client = getSupabaseClient(draft);
    if (!client) {
      setAuthMsg('Preencha URL e Anon Key do Supabase primeiro.');
      return;
    }
    const res =
      mode === 'login'
        ? await client.auth.signInWithPassword({ email, password })
        : await client.auth.signUp({ email, password });
    if (res.error) {
      setAuthMsg(res.error.message);
    } else {
      onSetUser(res.data.user ?? null);
      setAuthMsg(
        mode === 'login'
          ? 'Autenticado! Workspace vinculado a user_<id>.'
          : 'Conta criada! Verifique seu e-mail se exigido pelo projeto.'
      );
    }
  };

  const handleSignOut = async () => {
    const client = getSupabaseClient(draft);
    if (client) await client.auth.signOut();
    onSetUser(null);
    setAuthMsg('Sessão encerrada. Modo rápido por workspace_id ativo.');
  };

  const handleCopyDeepLink = async () => {
    try {
      await navigator.clipboard.writeText(magicDeepLink);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-lg bg-[#0f1623] border border-slate-700 rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Cloud className="w-4 h-4 text-emerald-400" />
              Sincronização Supabase (Web ↔ Android)
            </h3>
            <p className="text-[11px] text-slate-400 font-mono mt-0.5">
              Tabela: public.pulsequant_workspaces · ID: {activeWorkspace}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs">
          {(syncMessage || authMsg) && (
            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-200">
              {syncMessage || authMsg}
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-slate-400 mb-1">Supabase Project URL</label>
              <input
                type="url"
                value={draft.url}
                onChange={(e) => setDraft((p) => ({ ...p, url: e.target.value }))}
                placeholder="https://xxxxx.supabase.co"
                className="w-full min-h-[44px] px-3 font-mono bg-[#090d16] border border-slate-700 rounded-xl text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">Supabase Anon Key (pública)</label>
              <input
                type="password"
                value={draft.anonKey}
                onChange={(e) => setDraft((p) => ({ ...p, anonKey: e.target.value }))}
                placeholder="eyJhbGciOi..."
                className="w-full min-h-[44px] px-3 font-mono bg-[#090d16] border border-slate-700 rounded-xl text-slate-100"
              />
            </div>

            <div>
              <label className="block text-slate-400 mb-1">
                Workspace ID (Modo Rápido sem Login)
              </label>
              <input
                type="text"
                value={draft.workspaceId}
                onChange={(e) => setDraft((p) => ({ ...p, workspaceId: e.target.value }))}
                placeholder="carteira-principal"
                className="w-full min-h-[44px] px-3 font-mono bg-[#090d16] border border-slate-700 rounded-xl text-slate-100"
              />
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSave}
                className="min-h-[42px] px-4 font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 rounded-xl cursor-pointer"
              >
                Salvar Conexão
              </button>
              <button
                type="button"
                disabled={syncBusy}
                onClick={onPull}
                className="min-h-[42px] px-3.5 font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CloudDownload className="w-3.5 h-3.5" />
                Puxar Nuvem
              </button>
              <button
                type="button"
                disabled={syncBusy}
                onClick={onPush}
                className="min-h-[42px] px-3.5 font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CloudUpload className="w-3.5 h-3.5" />
                Enviar Nuvem
              </button>
            </div>
          </div>

          {/* Supabase Auth opcional */}
          <div className="pt-4 border-t border-slate-800 space-y-2.5">
            <div className="font-semibold text-slate-200">
              Supabase Auth (opcional — vincula a user_&lt;id&gt;)
            </div>
            {sbUser ? (
              <div className="flex items-center justify-between p-3 rounded-xl bg-[#090d16] border border-slate-800">
                <span className="text-emerald-300 font-mono truncate">{sbUser.email}</span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 rounded-lg text-slate-200 cursor-pointer"
                >
                  Sair
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="E-mail"
                    className="min-h-[42px] px-3 bg-[#090d16] border border-slate-700 rounded-xl text-slate-100"
                  />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Senha"
                    className="min-h-[42px] px-3 bg-[#090d16] border border-slate-700 rounded-xl text-slate-100"
                  />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleAuth('login')}
                    className="min-h-[40px] px-3.5 bg-slate-800 hover:bg-slate-700 rounded-xl text-slate-200 cursor-pointer"
                  >
                    Entrar
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAuth('signup')}
                    className="min-h-[40px] px-3.5 bg-slate-800 hover:bg-slate-700 rounded-xl text-slate-200 cursor-pointer"
                  >
                    Criar Conta
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Android Deep Link / Magic Hash Link */}
          {draft.url && draft.anonKey && (
            <div className="pt-4 border-t border-slate-800 space-y-2">
              <div className="font-semibold text-slate-200">
                Deep Link Android (pulsequant://auth)
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={magicDeepLink}
                  className="flex-1 min-h-[40px] px-3 font-mono text-[11px] bg-[#090d16] border border-slate-700 rounded-xl text-slate-400"
                />
                <button
                  type="button"
                  onClick={handleCopyDeepLink}
                  className="min-h-[40px] px-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedLink ? 'Copiado' : 'Copiar'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

interface AlertsModalProps {
  isOpen: boolean;
  onClose: () => void;
  alerts: Array<{ id: string; level: 'green' | 'sell' | 'macro'; title: string; detail: string }>;
}

export const SmartAlertsModal: React.FC<AlertsModalProps> = ({
  isOpen,
  onClose,
  alerts,
}) => {
  const [notifFeedback, setNotifFeedback] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleSendTestAlert = async () => {
    const first = alerts[0];
    const res = await triggerLocalAlert(
      first ? `PulseQuant: ${first.title}` : 'PulseQuant: Alerta de Janela Verde',
      first ? first.detail : 'Monitoramento ativo para entradas ideais e alvos de venda.'
    );
    setNotifFeedback(
      res.delivered
        ? `Notificação disparada via canal ${res.channel}.`
        : 'Notificação registrada no app (permissão nativa ativa ao compilar no Android Studio).'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-md bg-[#0f1623] border border-slate-700 rounded-t-2xl sm:rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            <Bell className="w-4 h-4 text-cyan-400" />
            Alertas Inteligentes ({alerts.length})
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto text-xs">
          {notifFeedback && (
            <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-300">
              {notifFeedback}
            </div>
          )}

          {alerts.length === 0 ? (
            <div className="py-6 text-center text-slate-400">
              Nenhum alerta crítico para hoje.
            </div>
          ) : (
            alerts.map((al) => (
              <div
                key={al.id}
                className="p-3.5 rounded-xl bg-[#090d16] border border-slate-800 space-y-1"
              >
                <div
                  className={`font-semibold ${
                    al.level === 'green'
                      ? 'text-emerald-400'
                      : al.level === 'sell'
                        ? 'text-rose-400'
                        : 'text-amber-300'
                  }`}
                >
                  {al.title}
                </div>
                <div className="text-slate-400">{al.detail}</div>
              </div>
            ))
          )}

          <button
            type="button"
            onClick={handleSendTestAlert}
            className="w-full min-h-[44px] mt-2 font-semibold text-slate-950 bg-emerald-500 hover:bg-emerald-400 rounded-xl cursor-pointer"
          >
            Disparar Notificação Local Agora
          </button>
        </div>
      </div>
    </div>
  );
};

interface AndroidBuildModalProps {
  isOpen: boolean;
  onClose: () => void;
  payload: PulseQuantPayload;
}

export const AndroidBuildModal: React.FC<AndroidBuildModalProps> = ({
  isOpen,
  onClose,
}) => {
  const [copiedCmd, setCopiedCmd] = useState(false);

  if (!isOpen) return null;

  const commands = `npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/local-notifications @capacitor/status-bar @capacitor/splash-screen @capacitor/app
npm run build
npx cap add android
npx cap sync android
npx cap open android`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(commands);
      setCopiedCmd(true);
      window.setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full sm:max-w-lg bg-[#0f1623] border border-slate-700 rounded-t-2xl sm:rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              Projeto Android (Capacitor 6) Pronto
            </h3>
            <p className="text-[11px] text-slate-400 mt-0.5">{getRuntimePlatformLabel()}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto text-xs text-slate-300">
          <div className="space-y-1.5">
            <div className="font-semibold text-slate-100">
              Arquivos Android incluídos neste projeto:
            </div>
            <ul className="list-disc pl-5 space-y-1 text-slate-400 font-mono text-[11px]">
              <li>capacitor.config.json (CapacitorHttp ativo, Splash #090d16, StatusBar dark)</li>
              <li>android/app/src/main/AndroidManifest.xml (Internet, Notificações, Deep Link pulsequant://auth)</li>
              <li>android/app/src/main/java/com/pulsequant/app/MainActivity.java (BridgeActivity + barra #090d16)</li>
              <li>supabase_setup.sql (Tabela public.pulsequant_workspaces + RLS)</li>
            </ul>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-100">
                Comandos para gerar o APK no Android Studio:
              </span>
              <button
                type="button"
                onClick={handleCopy}
                className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 rounded-lg text-[11px] inline-flex items-center gap-1 cursor-pointer"
              >
                {copiedCmd ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                {copiedCmd ? 'Copiado' : 'Copiar'}
              </button>
            </div>
            <pre className="p-3.5 rounded-xl bg-[#090d16] border border-slate-800 font-mono text-[11px] text-emerald-300 overflow-x-auto leading-relaxed">
              {commands}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
};
