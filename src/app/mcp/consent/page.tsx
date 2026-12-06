import { redirect } from "next/navigation";
import { mcpConfig } from "@/lib/mcp/config";
import { LoginForm } from "@/app/login/LoginForm";
import { mcpConsentPath } from "@/lib/mcp/consent-url";
import { createClient, currentUser } from "@/lib/supabase/server";

async function consentRequest(id: string) {
  const config = mcpConfig();
  if (config.problems) return { message: "Compass setup is incomplete. " + config.problems.join(" ") } as const;
  const client = await createClient();
  const { data, error } = await client.auth.oauth.getAuthorizationDetails(id);
  if (error || !data) {
    return { message: "Compass couldn’t open this request. Return to ChatGPT and start a fresh connection." } as const;
  }
  if ("redirect_url" in data) redirect(data.redirect_url);
  if (data.client.id !== config.clientId && data.client.id !== config.writerClientId) {
    return { message: "Compass does not recognize this OAuth client." } as const;
  }
  return { oauth: client.auth.oauth, details: data };
}

function ConsentMessage({ message }: { message: string }) {
  return <main className="prologue"><div className="pro"><div className="step-body">
    <h1>Connect Compass to ChatGPT</h1>
    <p>{message}</p>
  </div></div></main>;
}

export default async function Consent({ searchParams }: { searchParams: Promise<{ authorization_id?: string | string[] }> }) {
  const authorizationId = (await searchParams).authorization_id;
  const id = typeof authorizationId === "string" ? authorizationId : "";
  if (!mcpConsentPath(id)) {
    return <ConsentMessage message="Start the connection from the Compass plugin in ChatGPT. Supabase will bring you here with an authorization request." />;
  }
  const config = mcpConfig();
  if (config.problems) return <ConsentMessage message={config.problems.join(" ")} />;
  if (!await currentUser()) {
    return <main className="prologue"><div className="pro login">
      <div className="step-body">
        <h1>Sign in to connect Compass</h1>
        <p>Paste your sign-in link or enter the email code here to continue to the permission screen.</p>
      </div>
      <LoginForm authorizationId={id} />
    </div></main>;
  }
  const request = await consentRequest(id);
  if (request.message !== undefined) return <ConsentMessage message={request.message} />;
  const { details } = request;
  async function decide(form: FormData) {
    "use server";
    const request = await consentRequest(id);
    if (request.message !== undefined) redirect(mcpConsentPath(id) ?? "/mcp/consent");
    const { oauth } = request;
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
    {details.client.id === config.writerClientId && <p>You also grant permission to complete your saved next step and log the minutes you report as a checkpoint.</p>}
    <p>Signing in as {details.user.email}. Requested identity scopes: {details.scope}.</p>
    <form action={decide}><button name="decision" value="allow">Allow access</button>
      <button name="decision" value="deny">Decline</button></form>
  </div></div></main>;
}
