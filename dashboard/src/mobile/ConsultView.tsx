import { useEffect } from "react";

import { ConsultSurface } from "@/components/ConsultSurface";
import { useConsult } from "@/lib/useConsult";
import type { DashboardSocket } from "@/lib/ws";
import { ChatView } from "@/mobile/ChatView";

export function ConsultView({
  initialThreadKey = null,
  onOpenFiles,
  socket = null,
}: {
  initialThreadKey?: string | null;
  onOpenFiles: (path: string) => void;
  socket?: DashboardSocket | null;
}) {
  const consult = useConsult(initialThreadKey, socket);
  const selectThread = consult.selectThread;

  useEffect(() => {
    if (initialThreadKey) selectThread(initialThreadKey);
  }, [initialThreadKey, selectThread]);

  return (
    <ConsultSurface
      variant="mobile"
      groups={consult.groups}
      error={consult.error}
      selectedKey={consult.selectedKey}
      onSelect={selectThread}
      detail={consult.detail}
      detailLoading={consult.detailLoading}
      brief={consult.brief}
      briefLoading={consult.briefLoading}
      messages={consult.messages}
      transcriptLoading={consult.loading || consult.transcriptLoading}
      sending={consult.sending}
      streaming={consult.streaming}
      onSend={consult.sendFollowUp}
      onStop={consult.stop}
      onOpenFiles={onOpenFiles}
      refreshThreads={consult.refresh}
      renderChat={(props) => (
        <ChatView
          messages={props.messages}
          streaming={props.streaming}
          loading={props.loading}
          onSend={props.onSend}
          onStop={props.onStop}
          onNewChat={props.onNewConsult}
          onOpenFile={props.onOpenFile}
          sessionKey={consult.selectedKey ?? undefined}
          leading={props.leading}
          leadingAfterFirst={props.leadingAfterFirst}
          onBrowseFiles={() => props.onOpenFile("")}
          showScrollbar
        />
      )}
    />
  );
}
