import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { isSupabaseUuid } from "./user-id";

type DeleteUserDataInput = {
  userId: string;
  phoneNumber?: string | null;
  confirm: "DELETE";
};

type KycPaths = {
  pan_card_path?: string | null;
  aadhaar_card_path?: string | null;
  salary_slip_path?: string | null;
  bank_statement_path?: string | null;
  cibil_report_path?: string | null;
};

const KYC_BUCKET = "kyc-docs";

function hasSupabaseAdminEnv() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

function syntheticFirebaseEmail(uid: string) {
  return `${uid.replace(/[^a-zA-Z0-9._-]/g, "_")}@firebase.loanmatch.local`;
}

function cleanPhone(phone?: string | null) {
  return phone?.trim() || null;
}

function isStoragePath(value: unknown) {
  const path = String(value ?? "").trim();
  if (!path || path.startsWith("local:")) return false;
  if (/^https?:\/\//i.test(path)) return false;
  return path;
}

async function assertSupabaseUserCanDelete(inputUserId: string) {
  if (!isSupabaseUuid(inputUserId)) return;
  const authHeader = getRequest()?.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.replace("Bearer ", "") : "";
  if (!token) throw new Error("Please sign in again before deleting your data.");

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || data.user?.id !== inputUserId) {
    throw new Error("You can only delete your own data.");
  }
}

async function assertRequesterIsAdmin(targetUserId?: string) {
  const authHeader = getRequest()?.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.replace("Bearer ", "") : "";
  if (!token) throw new Error("Please sign in again before deleting user data.");

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  const requesterId = data.user?.id;
  if (error || !requesterId) {
    throw new Error("Please sign in again before deleting user data.");
  }
  if (targetUserId && requesterId === targetUserId) {
    throw new Error("Admins cannot delete their own account from this screen.");
  }

  const { data: role, error: roleError } = await supabaseAdmin
    .from("user_roles")
    .select("id")
    .eq("user_id", requesterId)
    .eq("role", "admin")
    .maybeSingle();
  if (roleError || !role) {
    throw new Error("Only admins can delete user data.");
  }
}

async function resolveDatabaseUserIds(input: DeleteUserDataInput) {
  const ids = new Set<string>();
  if (isSupabaseUuid(input.userId)) ids.add(input.userId);

  if (!isSupabaseUuid(input.userId)) {
    const syntheticEmail = syntheticFirebaseEmail(input.userId);
    const { data: emailProfile } = await supabaseAdmin
      .from("profiles")
      .select("id")
      .eq("email", syntheticEmail)
      .maybeSingle();
    if (emailProfile?.id) ids.add(emailProfile.id);

    const phone = cleanPhone(input.phoneNumber);
    if (phone) {
      const { data: phoneProfiles } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("phone", phone);
      for (const profile of phoneProfiles ?? []) {
        if (profile.id) ids.add(profile.id);
      }
    }
  }

  return Array.from(ids);
}

function collectKycPaths(rows: KycPaths[], paths: Set<string>) {
  for (const row of rows) {
    for (const key of [
      "pan_card_path",
      "aadhaar_card_path",
      "salary_slip_path",
      "bank_statement_path",
      "cibil_report_path",
    ] as const) {
      const path = isStoragePath(row[key]);
      if (path) paths.add(path);
    }
  }
}

async function listStoragePrefix(prefix: string, paths: Set<string>) {
  const { data, error } = await supabaseAdmin.storage.from(KYC_BUCKET).list(prefix, {
    limit: 1000,
    sortBy: { column: "name", order: "asc" },
  });
  if (error) {
    console.warn(`[deleteUserData] Could not list ${KYC_BUCKET}/${prefix}`, error);
    return;
  }

  for (const item of data ?? []) {
    const path = `${prefix}/${item.name}`;
    if ((item as any).id === null) {
      await listStoragePrefix(path, paths);
    } else {
      paths.add(path);
    }
  }
}

async function removeStoragePaths(paths: Set<string>) {
  const all = Array.from(paths);
  let deleted = 0;
  for (let i = 0; i < all.length; i += 100) {
    const batch = all.slice(i, i + 100);
    const { error } = await supabaseAdmin.storage.from(KYC_BUCKET).remove(batch);
    if (error) {
      console.warn("[deleteUserData] Storage delete failed", error);
    } else {
      deleted += batch.length;
    }
  }
  return deleted;
}

async function deleteTableRows(userIds: string[]) {
  if (!userIds.length) return;
  await supabaseAdmin.from("loan_applications").delete().in("user_id", userIds);
  await supabaseAdmin.from("my_loans").delete().in("user_id", userIds);
  await supabaseAdmin.from("kyc_submissions").delete().in("user_id", userIds);
  await supabaseAdmin.from("user_roles").delete().in("user_id", userIds);
  await supabaseAdmin.from("staff").update({ user_id: null }).in("user_id", userIds);
  await supabaseAdmin.from("profiles").delete().in("id", userIds);
}

export const deleteCompleteUserData = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data as DeleteUserDataInput)
  .handler(async ({ data }) => {
    if (data.confirm !== "DELETE") throw new Error("Deletion confirmation is required.");
    if (!data.userId) throw new Error("Missing user id.");

    if (!hasSupabaseAdminEnv()) {
      return { localOnly: true, deletedUserIds: [data.userId], storageFilesDeleted: 0 };
    }

    await assertSupabaseUserCanDelete(data.userId);

    const dbUserIds = await resolveDatabaseUserIds(data);
    const storagePrefixes = Array.from(new Set([data.userId, ...dbUserIds].filter(Boolean)));
    const storagePaths = new Set<string>();

    if (dbUserIds.length) {
      const { data: kycRows } = await supabaseAdmin
        .from("kyc_submissions")
        .select("pan_card_path, aadhaar_card_path, salary_slip_path, bank_statement_path, cibil_report_path")
        .in("user_id", dbUserIds);
      collectKycPaths((kycRows ?? []) as KycPaths[], storagePaths);
    }

    for (const prefix of storagePrefixes) {
      await listStoragePrefix(prefix, storagePaths);
    }

    const storageFilesDeleted = await removeStoragePaths(storagePaths);
    await deleteTableRows(dbUserIds);

    return {
      localOnly: false,
      deletedUserIds: Array.from(new Set([data.userId, ...dbUserIds])),
      storageFilesDeleted,
    };
  });

export const deleteUserDataAsAdmin = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data as DeleteUserDataInput)
  .handler(async ({ data }) => {
    if (data.confirm !== "DELETE") throw new Error("Deletion confirmation is required.");
    if (!data.userId) throw new Error("Missing user id.");
    if (!hasSupabaseAdminEnv()) throw new Error("Admin deletion is not configured on this server.");
    if (!isSupabaseUuid(data.userId)) throw new Error("Invalid user id.");

    await assertRequesterIsAdmin(data.userId);

    const dbUserIds = await resolveDatabaseUserIds(data);
    const storagePrefixes = Array.from(new Set([data.userId, ...dbUserIds].filter(Boolean)));
    const storagePaths = new Set<string>();

    if (dbUserIds.length) {
      const { data: kycRows } = await supabaseAdmin
        .from("kyc_submissions")
        .select("pan_card_path, aadhaar_card_path, salary_slip_path, bank_statement_path, cibil_report_path")
        .in("user_id", dbUserIds);
      collectKycPaths((kycRows ?? []) as KycPaths[], storagePaths);
    }

    for (const prefix of storagePrefixes) {
      await listStoragePrefix(prefix, storagePaths);
    }

    const storageFilesDeleted = await removeStoragePaths(storagePaths);
    await deleteTableRows(dbUserIds);

    for (const userId of dbUserIds) {
      const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
      if (error && !/not found|does not exist/i.test(error.message)) {
        console.warn(`[deleteUserDataAsAdmin] Auth user delete failed for ${userId}`, error);
      }
    }

    return {
      localOnly: false,
      deletedUserIds: Array.from(new Set([data.userId, ...dbUserIds])),
      storageFilesDeleted,
    };
  });

export const deleteLoanApplicationAsAdmin = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data as { applicationId: string; confirm: "DELETE" })
  .handler(async ({ data }) => {
    if (data.confirm !== "DELETE") throw new Error("Deletion confirmation is required.");
    if (!data.applicationId) throw new Error("Missing application id.");
    if (!hasSupabaseAdminEnv()) throw new Error("Admin deletion is not configured on this server.");

    await assertRequesterIsAdmin();

    const { data: deleted, error } = await supabaseAdmin
      .from("loan_applications")
      .delete()
      .eq("id", data.applicationId)
      .select("id")
      .maybeSingle();

    if (error) throw error;
    if (!deleted?.id) throw new Error("Application was not found or was already deleted.");

    return { deletedApplicationId: deleted.id };
  });
