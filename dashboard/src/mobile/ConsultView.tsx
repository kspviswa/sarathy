import { useEffect } from "react";

import { ConsultSurface } from "@/components/ConsultSurface";
import { useConsult } from "@/lib/useConsult";
import type { ConsultThread } from "@/lib/types";
import { ChatView } from "@/mobile/ChatView";

export function ConsultView({
  initialThreadKey = null,
  onNewConsult,
  onOpenFiles,
}: {
  initialThreadKey?: string | null;
  onNewConsult: (thread: ConsultThread | null) => void;
  onOpenFiles: (path: string) => void;
}) {
  const consult = useConsult(initialThreadKey);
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
      onSend={consult.sendFollowUp}
      onStop={consult.stop}
      onOpenFiles={onOpenFiles}
      onNewConsult={() => onNewConsult(consult.selectedThread)}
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
          onBrowseFiles={() => props.onOpenFile("")}
          footer={props.footer}
        />
      )}
    />
  );
}
