import { notFound, redirect } from "next/navigation";
import { mcpConfig } from "@/lib/mcp/config";
import { LoginForm } from "@/app/login/LoginForm";
import { mcpConsentPath } from "@/lib/mcp/consent-url";
import { createClient, currentUser } from "@/lib/supabase/server";

async function consentRequest(id: string) {
  const config = mcpConfig();
  if (config.problems || !mcpConsentPath(id)) notFound();
  const client = await createClient();
  const { data, error } = await client.auth.oauth.getAuthorizationDetails(id);
  if (error || !data) notFound();
  if ("redirect_url" in data) redirect(data.redirect_url);
  if (data.client.id !== config.clientId) notFound();
  return { oauth: client.auth.oauth, details: data };
}

export default async function Consent({ searchParams }: { searchParams: Promise<{ authorization_id?: string }> }) {
  const id = (await searchParams).authorization_id ?? "";
  if (mcpConfig().problems || !mcpConsentPath(id)) notFound();
  if (!await currentUser()) {
    return <main className="prologue"><div className="pro login">
      <div className="step-body">
        <h1>Sign in to connect Compass</h1>
        <p>Paste your sign-in link or enter the email code here to continue to the permission screen.</p>
      </div>
      <LoginForm authorizationId={id} />
    </div></main>;
  }
  const { details } = await consentRequest(id);
  async function decide(form: FormData) {
    "use server";
    const { oauth } = await consentRequest(id);
    const options = { skipBrowserRedirect: true };
    const { data, error } = form.get("decision") === "allow"
      ? await oauth.approveAuthorization(id, options)
      : await oauth.denyAuthorization(id, options);
    if (error || !data) throw new Error("The connection request expired. Start again from your assistant.");
    redirect(data.redirect_url);
  }
  return <main className="prologue"><div className="pro"><div className="step-body">
    <h1>Connect {details.client.name} to Compass?</h1>
    <p>The assistant can read your local date, active main quests and saved next step.</p>
    <p>Signing in as {details.user.email}. Requested identity scopes: {details.scope}.</p>
    <form action={decide}><button name="decision" value="allow">Allow access</button>
      <button name="decision" value="deny">Decline</button></form>
  </div></div></main>;
}
