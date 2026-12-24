---
title: "convex-fleet: Servers for Convex, any cloud"
description: "Create, track and delete cloud servers and the resources around them, reserved IPs, firewalls, SSH keys and images, on Hetzner, AWS, Vultr, Linode, DigitalOcean and Google Compute Engine, from your Convex functions. It provisions and records; it doesn't run a lifecycle."
layout: hextra-home
toc: false
---

<div class="fl-home">

<div class="fl-hero">

{{< hextra/hero-badge link="/verified-live/" >}}
Released and tested live on Hetzner, AWS, GCP, Vultr, Linode and DigitalOcean&nbsp;→
{{< /hextra/hero-badge >}}

{{< hextra/hero-headline >}}
Servers for Convex, any cloud.
{{< /hextra/hero-headline >}}

<div class="fl-hero-lead">

{{< hextra/hero-subtitle >}}
Create, track and delete cloud servers and the resources around them, **reserved IPs, firewalls, SSH keys and images**, from your Convex functions. It provisions and records; it doesn't run a lifecycle. Deploying, sleeping, waking and updating stay in your app, and so does the boot script.
{{< /hextra/hero-subtitle >}}

</div>

<div class="fl-install">

```sh
bun add @sayedhfatimi/convex-fleet
```

<a class="fl-npm" href="https://www.npmjs.com/package/@sayedhfatimi/convex-fleet"><svg aria-hidden="true" viewBox="0 0 16 16" width="14" height="14"><path fill="#cb3837" d="M0 0h16v16H0z"/><path fill="#fff" d="M3 3h10v10h-2.5V5.5H8V13H3z"/></svg><span>@sayedhfatimi/convex-fleet on npm</span></a>

</div>

<div class="fl-ctas">

{{< hextra/hero-button text="Get started" link="/get-started/" >}}
{{< hextra/hero-button text="Live demo" link="https://demo.convex-fleet.dev" >}}

</div>

</div>

<div class="fl-section">

{{< hextra/hero-section >}}
What it does
{{< /hextra/hero-section >}}

<p class="fl-section-lead">One client, <code>Fleet</code>, built from the accounts, regions, firewalls and key sets you declare in code. Every adapter calls its provider's HTTP API with <code>fetch</code> in Convex's default runtime: no provider SDK and no Node actions. All six are supported: each passed its live test against a real account, and <a href="/providers/#capabilities-by-provider">Providers</a> marks which capabilities that test proved.</p>

{{< hextra/feature-grid >}}
  {{< hextra/feature-card
    title="A row before every call"
    subtitle="Every create writes its row first, with a fresh random token, and only then calls the provider. A create whose reply was lost is marked `unknown`, never `failed`, and found again by its token wherever the provider can carry one."
    link="/the-register/"
  >}}
  {{< hextra/feature-card
    title="A sweep that deletes only yours"
    subtitle="Every resource its provider can label carries the deployment's fleet id. The daily sweep deletes this deployment's orphans and expired resources past the grace, and only reports everything else, with a reason."
    link="/the-sweep/"
  >}}
  {{< hextra/feature-card
    title="Regions with failover"
    subtitle="A region is an ordered list of candidates, each an account, a location and a server type. A create moves to the next only on a capacity or quota refusal: capacity on all six providers, quota on Hetzner, AWS and GCP only. Each attempt is its own row."
    link="/regions-and-failover/"
  >}}
  {{< hextra/feature-card
    title="A live catalog"
    subtitle="Each account's locations, server types, net prices and stock, and its limits where the provider has a limits API, synced from the providers on a schedule and read reactively. Your app never types a price in."
    link="/catalog-and-prices/"
  >}}
  {{< hextra/feature-card
    title="Reserved IPs"
    subtitle="Addresses that live independently of servers, so one can outlive its server and be bound to the next. Deleting a server never deletes its reserved IP."
    link="/reserved-ips/"
  >}}
  {{< hextra/feature-card
    title="A booted signal"
    subtitle="Once its boot script has done its work, each server `POST`s its single-use token to the booted URL, in the body or an `Authorization` header, never in the URL, and its row moves to `booted`. A server that hasn't called by the deadline raises `bootMissed`, once."
    link="/boot-scripts/"
  >}}
{{< /hextra/feature-grid >}}

</div>

<div class="fl-section">

{{< hextra/hero-section >}}
What you can build
{{< /hextra/hero-section >}}

<p class="fl-section-lead">Each page shows the code, and the docs' code samples are type-checked against the real API.</p>

{{< hextra/feature-grid >}}
  {{< use-case title="Servers that clean up after themselves" link="/servers/" >}}
Give a server create an `expiresAt`, and the sweep deletes the server after it, whatever the app does: a probe or a build box that cleans up after itself, even if the app forgets it. A protected server is reported, never deleted.
  {{< /use-case >}}
  {{< use-case title="Sleep a server, keep its address" link="/reserved-ips/" >}}
Delete the server and its reserved IP's row stays live, so the sweep leaves the address alone. Wake it as a new server on the same address.
  {{< /use-case >}}
  {{< use-case title="Bring running servers in" link="/adoption/" >}}
`adopt` brings resources that already exist at a provider into the register without replacing them, so the sweep, usage and deletes cover them too. Adopted rows are protected from the start.
  {{< /use-case >}}
  {{< use-case title="Hear when a price changes" link="/events/" >}}
Your `onEvent` hook gets a `catalogChanged` event when a price changes, a deprecation is announced or a type is withdrawn, naming the account, the type and, where they apply, the old and new values.
  {{< /use-case >}}
  {{< use-case title="Bill your customers by the hour" link="/usage/" >}}
Resource-hours and cost over a period, by tenant, account, kind and currency. Time starts when the provider is asked and stops at deletion or when the resource is first seen missing, and a row with no price is counted unpriced, never at zero.
  {{< /use-case >}}
  {{< use-case title="One region, several providers" link="/regions-and-failover/" >}}
Declare `eu` as Hetzner in two locations and AWS in a third. Your app keeps the first attempt's id, and `get`, `delete` and `power` follow it to its latest attempt.
  {{< /use-case >}}
{{< /hextra/feature-grid >}}

</div>

<div class="fl-section">

{{< hextra/hero-section >}}
Built on convex-fleet
{{< /hextra/hero-section >}}

{{< hextra/feature-grid >}}
  {{< hextra/feature-card
    title="FleetDeck"
    subtitle="An open-source (Apache-2.0) desktop app, built with Tauri v2, for provisioning and tracking cloud servers on Hetzner, AWS, GCP, Vultr, Linode and DigitalOcean with your own provider keys. It runs a bundled self-hosted Convex backend with `@sayedhfatimi/convex-fleet`, and releases ship builds for every platform."
    link="https://github.com/sayedhfatimi/fleetdeck"
  >}}
{{< /hextra/feature-grid >}}

</div>

<div class="fl-docs-cta">

{{< hextra/hero-section heading="h3" >}}
Read the docs
{{< /hextra/hero-section >}}

<p>Start with <a href="/get-started/">Get started</a>: install and mount the component, declare a Hetzner and an AWS account and a region, and create a first server that boots and reports in. Then <a href="/what-your-app-writes/">What your app writes</a>, <a href="/security/">Security</a> and the <a href="/reference/">API reference</a>.</p>

</div>

</div>
