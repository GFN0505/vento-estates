import { type LagosDate, lagosDate } from "@vento-estates/domain";
import { asc, desc, eq, sql } from "drizzle-orm";
import { recordStaffAction } from "./activity.ts";
import { platformSettings } from "./platform-schema.ts";
import { Refused } from "./refused.ts";
import type { StaffAccess } from "./staff-access.ts";

export async function masterElectricityIsOn({ tx }: StaffAccess): Promise<boolean> {
  const { rows } = await tx.execute<{ value: number | null }>(
    sql`select platform_setting('electricity_on', lagos_today()) as value`,
  );
  return rows[0]?.value === 1;
}

/** Settings are never edited. A new row takes over from its start date, and the old one stays. */
async function insertSetting(
  { tx }: StaffAccess,
  name: "trial_days" | "electricity_on",
  value: number,
  startsOn: LagosDate | null,
): Promise<string> {
  const { rows } = await tx.execute<{ id: string }>(sql`
    insert into platform_settings (name, value, starts_on)
    values (${name}, ${value}, coalesce(${startsOn}::date, lagos_today())) returning id`);
  if (!rows[0]) throw new Error("The setting was not saved");
  return rows[0].id;
}

export async function getSettings(access: StaffAccess) {
  // For each start date, the newest row wins, as in platform_setting().
  const lengths = await access.tx
    .selectDistinctOn([platformSettings.startsOn], {
      id: platformSettings.id,
      days: platformSettings.value,
      startsOn: platformSettings.startsOn,
    })
    .from(platformSettings)
    .where(eq(platformSettings.name, "trial_days"))
    .orderBy(asc(platformSettings.startsOn), desc(platformSettings.id));
  const today = lagosDate(new Date());
  const current = lengths.findLast(({ startsOn }) => startsOn <= today);
  if (!current) throw new Error("There is no default trial length");
  return {
    trial: {
      current,
      upcoming: lengths.filter(({ startsOn }) => startsOn > today),
      latestId: await latestTrialLength(access),
    },
    electricity: { on: await masterElectricityIsOn(access) },
  };
}

async function latestTrialLength({ tx }: StaffAccess): Promise<string> {
  const [latest] = await tx
    .select({ id: platformSettings.id })
    .from(platformSettings)
    .where(eq(platformSettings.name, "trial_days"))
    .orderBy(desc(platformSettings.id))
    .limit(1);
  if (!latest) throw new Error("There is no default trial length");
  return latest.id;
}

/** Needs the `settings` lock, so of two changes the second sees the first. */
export async function changeTrialLength(
  access: StaffAccess,
  { days, startsOn, latestId }: { days: number; startsOn: LagosDate; latestId: string },
) {
  if ((await latestTrialLength(access)) !== latestId) throw new Refused("changed");
  const targetId = await insertSetting(access, "trial_days", days, startsOn);
  await recordStaffAction(access.tx, {
    action: "settings.trial_changed",
    targetId,
    details: { days, startsOn },
  });
  return getSettings(access);
}

/** Needs the `settings` lock. Does nothing if the switch is already that way. */
export async function switchMasterElectricity(access: StaffAccess, on: boolean) {
  if ((await masterElectricityIsOn(access)) !== on) {
    const targetId = await insertSetting(access, "electricity_on", on ? 1 : 0, null);
    await recordStaffAction(access.tx, {
      action: "settings.electricity_changed",
      targetId,
      details: { on },
    });
  }
  return getSettings(access);
}
