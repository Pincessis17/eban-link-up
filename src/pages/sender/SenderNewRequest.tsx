import { SenderNav } from "@/components/SenderNav";
import BookingForm from "@/components/BookingForm";

/** Posting a request. Step 1 also shows travellers already on the chosen route, to book directly. */
const SenderNewRequest = () => (
  <div className="min-h-screen bg-background">
    <SenderNav />
    <BookingForm />
  </div>
);

export default SenderNewRequest;
