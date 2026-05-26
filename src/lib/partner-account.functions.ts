import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

type CreatePartnerAccountInput = {
  email: string;
  password: string;
  name: string;
  mobile: string;
  location: string;
  companyName?: string | null;
};

function hasSupabaseAdminEnv() {
  return Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
}

async function assertRequesterIsAdmin() {
  const authHeader = getRequest()?.headers.get("authorization") ?? "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.replace("Bearer ", "") : "";
  if (!token) throw new Error("Please sign in again before creating partner accounts.");

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  const requesterId = data.user?.id;
  if (error || !requesterId) {
    throw new Error("Please sign in again before creating partner accounts.");
  }

  const { data: role, error: roleError } = await supabaseAdmin
    .from("user_roles")
    .select("id")
    .eq("user_id", requesterId)
    .eq("role", "admin")
    .maybeSingle();
  if (roleError || !role) {
    throw new Error("Only admins can create partner accounts.");
  }
}

async function findAuthUserIdByEmail(email: string) {
  for (let page = 1; page <= 10; page += 1) {
    const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    const found = data.users.find((user) => user.email?.toLowerCase() === email.toLowerCase());
    if (found?.id) return found.id;
    if (data.users.length < 1000) return null;
  }
  return null;
}

export const createPartnerAccount = createServerFn({ method: "POST" })
  .inputValidator((data: unknown) => data as CreatePartnerAccountInput)
  .handler(async ({ data }) => {
    if (!hasSupabaseAdminEnv()) {
      throw new Error(
        "Partner account creation is not configured. Missing Supabase service role key.",
      );
    }
    await assertRequesterIsAdmin();

    const email = data.email.trim().toLowerCase();
    const password = data.password;
    const name = data.name.trim();
    const mobile = data.mobile.trim();
    const location = data.location.trim();
    const companyName = data.companyName?.trim() || "";

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid partner email.");
    if (password.length < 6) throw new Error("Password must be at least 6 characters.");
    if (!name) throw new Error("Partner name is required.");
    if (!/^\+?[0-9\s-]{7,15}$/.test(mobile)) throw new Error("Enter a valid mobile number.");
    if (!location) throw new Error("Location is required.");

    let userId = await findAuthUserIdByEmail(email);
    if (!userId) {
      const { data: created, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: name,
          mobile,
          company_name: companyName,
          account_type: "partner",
        },
      });
      if (error || !created.user?.id) {
        throw new Error(error?.message ?? "Unable to create partner login.");
      }
      userId = created.user.id;
    } else {
      const { error } = await supabaseAdmin.auth.admin.updateUserById(userId, {
        password,
        email_confirm: true,
        user_metadata: {
          full_name: name,
          mobile,
          company_name: companyName,
          account_type: "partner",
        },
      });
      if (error) throw new Error(error.message);
    }

    await supabaseAdmin.from("profiles").upsert({
      id: userId,
      email,
      full_name: name,
      phone: mobile,
    });

    await supabaseAdmin.from("user_roles").upsert({
      user_id: userId,
      role: "user",
    });

    const { data: existingStaff, error: existingError } = await supabaseAdmin
      .from("staff")
      .select("id")
      .eq("user_id", userId)
      .maybeSingle();
    if (existingError) throw new Error(existingError.message);

    const staffPayload = {
      user_id: userId,
      name,
      designation: companyName ? `Partner - ${companyName}` : "Partner",
      location,
      mobile,
      active: true,
    };

    const result = existingStaff?.id
      ? await supabaseAdmin
          .from("staff")
          .update(staffPayload)
          .eq("id", existingStaff.id)
          .select("id")
          .single()
      : await supabaseAdmin.from("staff").insert(staffPayload).select("id").single();
    if (result.error) throw new Error(result.error.message);

    return {
      userId,
      staffId: result.data?.id,
      email,
      name,
    };
  });
