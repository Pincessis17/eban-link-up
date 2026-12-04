import { useEffect } from "react";
import { useParams } from "react-router-dom";
import { useCalls } from "@/components/CallProvider";

/** Where a "… is calling you" notification leads: shows the ringing screen, or the chat if the call is over. */
const CallLink = () => {
  const { callId } = useParams();
  const { openCall } = useCalls();
  useEffect(() => {
    if (callId) void openCall(callId);
  }, [callId, openCall]);
  return (
    <div className="min-h-screen bg-[#0C1119] text-[#FBF7EF] flex items-center justify-center font-body">
      <p aria-live="polite">Opening the call...</p>
    </div>
  );
};

export default CallLink;
