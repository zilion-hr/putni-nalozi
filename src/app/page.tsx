import PutniNaloziApp from "@/components/PutniNaloziApp";
import { INITIAL_SETTINGS } from "@/lib/demo-seed";

export default function Home() {
  return (
    <PutniNaloziApp
      initialSettings={INITIAL_SETTINGS}
      initialEmployees={[]}
      initialVehicles={[]}
      initialOrders={[]}
      initialLocoTrips={[]}
    />
  );
}
