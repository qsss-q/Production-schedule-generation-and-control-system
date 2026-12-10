import ru.evraz.koks.sim.planner.AlgorithmExperiment;
public class ExperimentSmoke {
 public static void main(String[] args) {
  for (int duration: new int[]{30,60,120}) {
   var a=AlgorithmExperiment.run(duration); var b=AlgorithmExperiment.run(duration);
   if (!a.equals(b) || a.rows().size()!=3) throw new AssertionError("replay");
   for (var r:a.rows()) if (r.discharges() <=0 || r.commonLate()>r.discharges() || r.ownLate()>r.discharges()) throw new AssertionError("counts");
   System.out.println(a);
  }
  try { AlgorithmExperiment.run(0); throw new AssertionError("validation"); } catch (IllegalArgumentException expected) {}
 }
}
