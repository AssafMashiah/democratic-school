// Count landing-page views without linking visits or collecting form fields.
if (!navigator.globalPrivacyControl && navigator.doNotTrack !== "1") {
  const url = location.origin + "/";
  fetch("https://eu.i.posthog.com/i/v0/e/", {
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    keepalive: true,
    headers: { "Content-Type": "text/plain" },
    body: JSON.stringify({
      api_key: "phc_vPdKuNx2cyDaqq8N4b2k98HgQDEAFQVMJnBupxtpw43a",
      event: "$pageview",
      properties: {
        distinct_id: crypto.randomUUID(),
        $current_url: url,
        $host: location.hostname,
        $pathname: "/",
        $process_person_profile: false,
        $geoip_disable: true,
        site: "democratic-school"
      }
    })
  }).catch(() => {});
}
