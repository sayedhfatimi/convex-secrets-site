---
title: "convex-secrets: Secrets for Convex, any key"
description: "A Convex component that stores your app's secrets encrypted: users' API keys, exchange keys a bot trades with, a provider key your backend calls with. Each secret is encrypted with AES-256-GCM under its group's data key, and each data key is wrapped by a key that AWS KMS or your deployment's environment holds."
layout: hextra-home
toc: false
---

<div class="cs-home">

<div class="cs-hero">

{{< hextra/hero-badge link="/verified-live/" >}}
AWS KMS tested live&nbsp;→
{{< /hextra/hero-badge >}}

{{< hextra/hero-headline >}}
Secrets for Convex, any key.
{{< /hextra/hero-headline >}}

<div class="cs-hero-lead">

{{< hextra/hero-subtitle >}}
Store your app's secrets encrypted: **users' API keys, exchange keys a bot trades with, a provider key your backend calls with**. Each secret is encrypted with AES-256-GCM under its group's data key, and each data key is wrapped by a key that AWS KMS or your deployment's environment holds. It stores secrets your app must read back; it is not a secret manager.
{{< /hextra/hero-subtitle >}}

</div>

<div class="cs-install">

```sh
bun add @sayedhfatimi/convex-secrets
```

<a class="cs-npm" href="https://www.npmjs.com/package/@sayedhfatimi/convex-secrets"><svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path fill="#cb3837" d="M0 0h16v16H0z"/><path fill="#fff" d="M3 3h10v10h-2.5V5.5H8V13H3z"/></svg><span>@sayedhfatimi/convex-secrets on npm</span></a>

</div>

<div class="cs-ctas">

{{< hextra/hero-button text="Get started" link="/get-started/" >}}
{{< hextra/hero-button text="Live demo" link="https://demo.convex-secrets.dev" >}}

</div>

</div>

<div class="cs-section">

{{< hextra/hero-section >}}
What it does
{{< /hextra/hero-section >}}

<p class="cs-section-lead">One client, <code>Secrets</code>, built from the keyrings you declare in code. The component runs in Convex's default runtime, with no Node actions and no AWS SDK, on Convex Cloud and on a self-hosted backend.</p>

{{< hextra/feature-grid >}}
  {{< hextra/feature-card
    title="A data key per group"
    subtitle="Every secret belongs to a group, and each group has one data key that encrypts all its secrets with AES-256-GCM, wrapped by its keyring's key-encryption key."
    link="/groups-and-secrets/"
  >}}
  {{< hextra/feature-card
    title="AWS KMS or env keys, one format"
    subtitle="An env keyring holds its key in the `SECRETS_KEKS` environment variable and a KMS keyring in AWS, where it never leaves; both store values the same way, and a deployment may use both at once."
    link="/keyrings/"
  >}}
  {{< hextra/feature-card
    title="Every ciphertext bound to its row"
    subtitle="A value is bound to its tenant, group and name through GCM's associated data, so a ciphertext copied to another row fails to decrypt instead of opening as the wrong secret."
    link="/format/"
  >}}
  {{< hextra/feature-card
    title="Rotation without downtime"
    subtitle="Rotate a keyring's key-encryption key as a paged, resumable job, give one group a new data key, or move a group to another keyring."
    link="/rotation/"
  >}}
  {{< hextra/feature-card
    title="Releasing a key, on purpose"
    subtitle="A keyring declared `releasable: true` can release a group's data key to your app for a worker you trust, recorded as a `key_released` event every time, and the worker opens the values with `@sayedhfatimi/convex-secrets/envelope`."
    link="/releasing-keys/"
  >}}
  {{< hextra/feature-card
    title="A readiness check"
    subtitle="`check()` runs a round trip through each keyring and reports what worked step by step, and when AWS refuses, it lists the likely fixes, most likely first."
    link="/check/"
  >}}
{{< /hextra/feature-grid >}}

</div>

<div class="cs-section">

{{< hextra/hero-section >}}
What you can build
{{< /hextra/hero-section >}}

<p class="cs-section-lead">Each page shows the code, and the docs' code blocks are type-checked copies of the example app, whose tests run every sample.</p>

{{< hextra/feature-grid >}}
  {{< use-case title="Your users' API keys" link="/guides/users-api-keys/" >}}
Each user saves their own keys for upstream services, sees them listed by a hint, and your app uses them on the server, never returning one to a browser.
  {{< /use-case >}}
  {{< use-case title="Start on env keys, move to KMS later" link="/guides/env-to-kms/" >}}
Start on an env keyring with no cloud account, and later move its groups to AWS KMS without downtime and without touching a value.
  {{< /use-case >}}
  {{< use-case title="A key per tenant" link="/tenants/" >}}
An optional `tenant` on every call keeps customers' secrets apart, and a KMS keyring's credentials callback may return a `keyArn` so a tenant's new groups are made under its own KMS key.
  {{< /use-case >}}
  {{< use-case title="Provider keys for the sibling components" link="/with-sibling-components/" >}}
The sibling components ask your app for provider keys through a credentials callback of your own. Those keys can live here instead of plain environment variables, read by the callback per call.
  {{< /use-case >}}
  {{< use-case title="A bot that decrypts outside Convex" link="/releasing-keys/" >}}
A trading bot on its own server needs the exchange keys of the user it trades for: your app releases the group's data key and sends it to the bot over an authenticated channel, and the bot opens the values with the envelope entry.
  {{< /use-case >}}
  {{< use-case title="A record of every change and release" link="/events/" >}}
Every change and every release records an event: who it was about (tenant, group, secret name, keyring), what happened and when, never a value or a key. Reads are not recorded.
  {{< /use-case >}}
{{< /hextra/feature-grid >}}

</div>

<div class="cs-docs-cta">

{{< hextra/hero-section heading="h3" >}}
Read the docs
{{< /hextra/hero-section >}}

<p>Start with <a href="/get-started/">Get started</a>: install the package, mount the component with its one environment variable, make a key, write the <code>Secrets</code> client and a credentials callback, and run the readiness check. Then <a href="/reads-and-writes/">Reads and writes</a>, <a href="/security/">Security</a> and the <a href="/reference/">API reference</a>.</p>

</div>

</div>
