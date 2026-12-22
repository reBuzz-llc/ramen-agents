# Free tiers: the models and search engines the family runs on

The family runs on free tiers only: no trial credit that turns into a bill and no paid plan, even a cheap one. Not every
provider's page says whether a card is needed, so keep a card off these accounts: with one on file, some providers bill
past the free amount. If a provider asks for a payment method before it answers, it is not used. The person running the
family signs up and creates every key by hand; **bots never sign up, log in or create keys**.

## Where keys go

Each key is one file: `common-data/keys/<name>.key` (for example `common-data/keys/groq.key`), holding only the key.
Lock it down with `chmod 600 common-data/keys/*.key`. The folder is in `.gitignore`, so a key is never committed. Each
provider's `api_key_file` in `common-data/configs/web-bots.toml` points at its file.

## How the chain works

Every web bot uses one shared list of providers, `provider_chain` in `web-bots.toml`, tried in order. A provider that
answers "rate limited", "over quota" or "down" is benched for a while (its `cooldown_minutes`), and the next one
answers. A provider with a `calls_per_day` cap is counted for the whole machine, so a stopped bot holds nothing back.
With every provider out, a member rests until one is back. No model runs on your Mac unless you add a local one yourself
(`fallback_provider = "ollama"` in `common-data/configs/local.toml`). Put the most generous
free tier first and the scarce ones last. A bot that needs a different order sets `model.provider_first`; it never gets
its own list.

**Use every free tier.** An allowance you do not use today is gone tomorrow. The dashboard's **Allowance** panel shows each
provider's calls and tokens today against its tier, and what is left, so you can see which free tier sits idle and
move it up the chain (see [dashboard.md](dashboard.md#allowance-use-every-free-tier)).

`~/Projects/bot/.venv/bin/bot --config <bot>/config.toml providers` prints the chain with today's calls and tokens per provider. An example
(made-up numbers):

```
1. zai: KEY - glm-4.5-flash - free model ($0 list price); its page does not state whether a card is needed
     today: decide 120 calls/800000 tok; write 40 calls/240000 tok
```

## Model providers

"Measured" means the family hit or observed the number itself. "Our cap" is a limit we set in config, not the
provider's. Everything else is "not measured".

| Provider | Free tier | What we measured | Our cap | Sign up |
|---|---|---|---|---|
| Z.ai (`zai`, glm-4.5-flash) | the flash models are listed at $0; the page does not state whether a card is needed; limits not published | about 1,575 calls and 9.4M tokens in one day (2026-10-14) with no limit hit | 3,000 calls/day | https://z.ai |
| Gemini (`gemini`) | free tier with an AI Studio key; the page does not state whether a card is needed. Its [terms](https://ai.google.dev/gemini-api/terms) say "Do not submit sensitive, confidential, or personal information to the Unpaid Services", so neither the agents nor the Validator's review give it lead data until you say yes in `sh scripts/add-key.sh gemini` | the larger flash model answered 429/503 at busy times; the lite model answered; limits not measured | none | https://aistudio.google.com/apikey |
| Groq (`groq`, gpt-oss-120b) | free tier; the page does not state whether a card is needed | about 8,000 tokens per minute and about 200,000 tokens per day; Groq's page now lists 100 requests per day | 100 calls/day | https://console.groq.com/keys |
| OpenRouter (`openrouter`, a `:free` model) | `:free` models only; the page does not state whether a card is needed | about 50 calls a day without credit; the free model often answers 429 upstream | 50 calls/day | https://openrouter.ai/keys |

**Not in the default chain** (checked 2026-11-21). These can charge, or stop at a credit, so a key file alone never switches
them on and cannot spend money by accident:

- **Mistral:** its docs say Free mode "doesn't include API access" and that "creating API keys and using the API require
  billing activation and pay-as-you-go" ([usage limits](https://docs.mistral.ai/admin/billing-usage/usage-limits)).
- **Ollama Cloud:** its $0 plan is "Pay per token for every cloud model" ([pricing](https://ollama.com/pricing)). A local
  Ollama model is separate, and only runs if you turn it on.
- **Speka:** a "$1 lifetime credit on every account", then pay per token ([speka.me](https://speka.me/)).

If you pay for one and want it, add its name to `provider_chain` in `common-data/configs/local.toml`, with a `calls_per_day`
cap.

## What each provider says about your prompts

Each prompt goes to the provider that answers it. We read these pages on 2026-11-23. Terms change, so read them again
before you add a key.

- **Z.ai:** for API users, its [terms](https://docs.z.ai/legal-agreement/terms-of-use) (updated April 14, 2026) say "we
  will not use your User Content for developing or improving Services unless you explicitly agree to such use." Its
  [privacy page](https://docs.z.ai/legal-agreement/privacy-policy) (updated September 29, 2025) says it does "not store
  any of the content the Customer or its End Users provide or generate". Other customer data is stored temporarily and
  deleted after the terms end, unless the law requires otherwise.
- **Gemini (free tier):** Google's [terms](https://ai.google.dev/gemini-api/terms) (effective March 23, 2026) say it
  uses what you submit "to
  provide, improve, and develop Google products and services and machine learning technologies", that "human reviewers
  may read, annotate, and process your API input and output", and "Do not submit sensitive, confidential, or personal
  information to the Unpaid Services."
- **Groq:** its [data page](https://console.groq.com/docs/your-data) (no date shown) says it "does not retain customer
  data for inference requests" by default. It may log inputs and outputs for up to 30 days to troubleshoot reliability
  or investigate abuse, longer if the law requires, and you can opt out in Data Controls. The page does not say whether
  API data trains models.
- **OpenRouter:** its [privacy policy](https://openrouter.ai/privacy) (updated August 31, 2026) says "OpenRouter does not
  use your Inputs or Outputs for model training" and "Some Model Providers may use your Inputs and Outputs for model
  training or improvement." Its [logging guide](https://openrouter.ai/docs/guides/privacy/logging) describes an account
  setting that stops routing to providers that may train, with separate settings for paid and free models. Neither page
  states the rule for `:free` models, so check that setting before you add the key.

## Search engines

| Engine | Free tier | How the family uses it | Sign up |
|---|---|---|---|
| FreeSerp | keyless | the second search, when SearXNG finds nothing | none |
| SearXNG | runs on your own Mac (127.0.0.1:8888); keyless | the main search; settings in `common-data/configs/searxng-settings.yml` | none (self-hosted) |
| DuckDuckGo MCP | keyless | optional, for the Research Analyst; works once you install its server yourself | none |
| LangSearch | free plan; the page does not state whether a card is needed | a backup for the Research Analyst; works once you add its key | https://langsearch.com |
| Parallel | $5 of free credit a month with a card on file (its page); past that it bills per use, so leave it out to stay card-free | not in the default search path: add `parallel` to a member's `search_engines` by hand to use it, after LangSearch | https://parallel.ai |
| Tavily | 1,000 credits a month; its pricing page: "No credit card required" | The CEO only, for special searches; never automatic | https://tavily.com |

Our daily caps for the keyed backups are set in `web-bots.toml`: `langsearch_per_day` (100) and `parallel_per_day`
(30). A search engine that rate-limits or bot-checks one bot is paused for every bot (`search_pause_file`).

## Every provider we know

Every provider in `common-data/providers.json`, the list the Providers page, `add-key.sh` and
`setup-check.py` read. Each has an Add key on the dashboard's Settings → Providers → All providers; one marked unusable or
set aside shows its reason before the key field, and none of them is ever suggested.

<!-- providers table: written by scripts/providers_table.py from common-data/providers.json; do not edit by hand -->

### In the default chain

Free model tiers the members use, in this order.

| Provider | Use | Free tier and card | Mark |
|---|---|---|---|
| [Z.ai](https://z.ai) | AI model | The flash model is list-priced $0; its page does not state whether a card is needed. | usable (team, 2026-11-06) |
| [Google AI Studio](https://aistudio.google.com/apikey) | AI model | Free; its page does not state whether a card is needed. It takes no lead data until you say yes in sh scripts/add-key.sh gemini, with Google's terms in front of you. | usable (team, 2026-11-06) |
| [Groq](https://console.groq.com/keys) | AI model | Free; its page does not state whether a card is needed. | usable (team, 2026-11-06) |
| [OpenRouter (free models only)](https://openrouter.ai/keys) | AI model | Only its :free models are used; its page does not state whether a card is needed. | usable (team, 2026-11-06): Free models only: the free pool is shared and can be rate-limited. |

### Other free keys

Optional; none is needed.

| Provider | Use | Free tier and card | Mark |
|---|---|---|---|
| [Mistral](https://console.mistral.ai) | AI model | A free plan, which you activate in its console (2026-11-24). Not in the default chain. | usable (team, 2026-11-06): New free accounts get no API access (Free mode answers 402); only older accounts still work. Checked 12-03. |
| [Dahl Inference](https://inference.dahl.global) | AI model | A free allowance that can run out; not in the default chain. | usable (team, 2026-11-06): Its free allowance can run out. |
| [Cloudflare Workers AI](https://developers.cloudflare.com/workers-ai/) | AI model | A free daily allowance; its API needs your account id as well as a key, so no member uses it yet. | usable (team, 2026-11-06): Free, not used by any member yet. |
| [QuickEmailVerification](https://quickemailverification.com) | Email check | Optional: Lead Gen checks an email before listing it. | usable (team, 2026-11-06): Lead Gen checks every email with it before a lead is recorded. |
| [Sniffmail](https://sniffmail.io) | Email check | Optional: the backup email check. | usable (team, 2026-11-06): The backup when QuickEmailVerification's daily credits run out. |
| [Tavily](https://tavily.com) | Search | 1,000 credits a month; its pricing page: "No credit card required". The CEO only, for special searches. | usable (team, 2026-11-06): For special searches: only the CEO calls it, never as an automatic fallback. |
| [LangSearch](https://langsearch.com) | Search | Free plan; its page does not state whether a card is needed. A backup for the Research Analyst when the searches before it find nothing. | usable (team, 2026-11-24): A backup for the Research Analyst when the searches before it find nothing. |
| [Token Harbor](https://tokenharbor.ai/) | AI model | Free. | usable (team, 2026-12-03) |

### Listed, not judged yet

What each provider's own page says, and the day we read it. Nobody has tested these.

| Provider | Use | Free tier and card | Mark |
|---|---|---|---|
| [Bytez](https://bytez.com) | AI model | "$0 / month - Get $1 in free credits", "Credits refresh every 4 weeks". Whether a card is needed: the page does not say. Read 2026-11-24. | not judged yet |
| [EzVerify](https://ezverify.app) | Email check | "200 free credits every month · No credit card". Read 2026-11-24. | not judged yet |
| [Microlink](https://microlink.io) | Tool | "25 requests / day", "Free forever plan, no credit card." Read 2026-11-24. | not judged yet |
| [TextPerfector](https://textperfector.com) | Tool | "Free plan alone includes 100 requests every month". Whether a card is needed: the page does not say. Read 2026-11-24. | not judged yet |

### Unusable

Tested by the ramen-agents team and found wanting, with the date of that test: a starting point.

| Provider | Use | Free tier and card | Mark |
|---|---|---|---|
| [FreeAI](https://free.ai) | AI model | "30,000 a day (free pool)" and "No credit card required" (its page, read 2026-11-24). Not in the default chain. | unusable (team, 2026-12-01): Too small to use. |
| [Apify](https://apify.com) | Tool | Free. | unusable (team, 2026-11-12): A web-scraping platform, not an AI model API: its key calls no model. |
| [Cerebras](https://cloud.cerebras.ai) | AI model | Not free. | unusable (team, 2026-11-23): Advertises a free tier, but the account asked for a payment method. |
| [DeepSeek](https://platform.deepseek.com) | AI model | Not free. | unusable (team, 2026-11-18): Pay-as-you-go from the first call. |
| [FreeTheAI](https://freetheai.org) | Tool | Free. | unusable (team, 2026-11-12): A listing site, not an API. |
| [LLM7.io](https://llm7.io) | AI model | Not free. | unusable (team, 2026-11-20): Needs a card. |
| [Moonshot (Kimi)](https://platform.kimi.ai) | AI model | Not free. | unusable (team, 2026-11-12): Pay as you go: not free, and it needs a card. |
| [Ollama Cloud](https://ollama.com/settings/keys) | AI model | Pay per token. Out of the default chain since 2026-11-21. | unusable (team, 2026-11-18): Needs credit bought before use. |
| [OpenAI](https://platform.openai.com) | AI model | Not free. | unusable (team, 2026-11-18): Asks for a card. |
| [OrcaRouter](https://orcarouter.ai) | AI model | Not free. | unusable (team, 2026-11-23): Asks you to buy credit. |
| [Perplexity](https://www.perplexity.ai) | AI model | Not free. | unusable (team, 2026-11-20): Needs a card. |
| [Replicate](https://replicate.com) | AI model | Not free. | unusable (team, 2026-11-18): Not free: it bills per second. |
| SummarizeAPI | AI model | Not free. | unusable (team, 2026-11-12): Needs a card. |
| [Together AI](https://api.together.ai) | AI model | Not free. | unusable (team, 2026-11-18): Trial credit, then paid. |
| [IBM watsonx.ai](https://www.ibm.com/watsonx) | AI model | Not free. | unusable (team, 2026-11-20): Needs a card. |
| Oh So Video | Tool | Free. | unusable (team, 2026-11-20): Not a key provider. |
| BazaarLink | AI model | Free. | unusable (team, 2026-11-06): Tiny quotas or one-off credit. |
| Cohere | AI model | Not free. | unusable (team, 2026-11-06): Asked for a card. |
| PlugSky | AI model | Free. | unusable (team, 2026-11-06): Tiny quotas or one-off credit. |
| SkillBoss | AI model | Free. | unusable (team, 2026-11-06): Tiny quotas or one-off credit. |
| Aion Labs | AI model | Free. | unusable (team, 2026-11-06): Asks for a card: API access needs a verified payment card. |
| GitHub Models | AI model | Free. | unusable (team, 2026-11-12): Retired on 30 July 2026 (docs.github.com/en/rest/models): its inference API, catalog and playground are gone; Copilot itself issues no API key. |

### Set aside on paper

Judged on paper, not tested, with the date of that judgement.

| Provider | Use | Free tier and card | Mark |
|---|---|---|---|
| [Bright Data](https://brightdata.com) | Tool | Free. | rejected (2026-11-23): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| Gonka Broker | AI model | Free. | rejected (2026-11-06): Its own pages call it “free or trial”, so the allowance may not last. |
| ModelScope | AI model | Free. | rejected (2026-11-23): Needs a real-name Alibaba Cloud account binding, and its docs point commercial users to commercial platforms. |
| kaggle | Tool | Not free. | rejected (2026-11-12): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| Claude Free | AI model | Not free. | rejected (2026-11-20): Free plan is for the chat app, not an API. |
| Exa | AI model | Not free. | rejected (2026-11-20): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| AgisHub MCP Server | Tool | Not free. | rejected (2026-11-25): No free API tier; every call is paid in USDC. |
| Kilo Code | AI model | Not free. | rejected (2026-11-25): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| Puter | AI model | Not free. | rejected (2026-11-25): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| Mixedbread | AI model | Not free. | rejected (2026-11-25): $5 of free credit once, then paid plans. |
| NVIDIA NIM | AI model | Not free. | rejected (2026-11-25): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| ZSky.ai | Tool | Not free. | rejected (2026-11-25): API access starts on the $99 a month Max plan. |
| FreeImgGen | Tool | Not free. | rejected (2026-11-25): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| GitHub Copilot | AI model | Not free. | rejected (2026-11-25): Free plan is for the editor: 2,000 completions a month. |
| NVIDIA API Catalog | AI model | Not free. | rejected (2026-11-25): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| Parallel Search API | Tool | Not free. | rejected (2026-11-25): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| Parallel Search | Tool | Not free. | rejected (2026-11-25): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| Admix | Tool | Not free. | rejected (2026-11-25): A chat app on a paid subscription, not an API. |
| Hugging Face Inference API | AI model | Not free. | rejected (2026-11-25): Free accounts get no monthly credits; credits must be bought. |
| Abstract API Company Enrichment | Tool | Not free. | rejected (2026-11-25): Company Enrichment is a paid plan, $37 a month. |
| Abstract API | Tool | Not free. | rejected (2026-11-25): Free tier is 100 requests once at sign-up (1,000 for IP lookups). |
| NVIDIA Build (NIM API) | AI model | Not free. | rejected (2026-11-25): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| CheckMail1 | Tool | Not free. | rejected (2026-11-25): 100 free credits once at sign-up, then pay as you go. |
| LlamaParse | Tool | Not free. | rejected (2026-11-26): Set aside by the ramen-agents team for its own setup. Its page shows a free offer, so it may suit yours: test it. |
| CometAPI | AI model | Not free. | rejected (2026-12-02): Trial credits once at sign-up, then paid per call. |

### No longer used

| Provider | Use | Free tier and card | Mark |
|---|---|---|---|
| Notion | Board | No longer used: the boards are on your dashboard. common-data/keys/notion.key can be deleted. | not judged yet |

<!-- end of the providers table -->

## Adding a provider

1. Check that its free tier needs no card and is not a time-limited trial.
2. Create the key yourself and save it as `common-data/keys/<name>.key` (`chmod 600`).
3. Add a `[model.providers.<name>]` table to `web-bots.toml` with `base_url`, `model`, `api_key_file` and a
   conservative `calls_per_day`, then add `<name>` to `provider_chain` in the place its free tier deserves. If the free
   tier is counted in tokens, add `tokens_per_day` or `tokens_per_month` from its pricing page; the Allowance panel
   then shows tokens left too (a monthly tier as today's fair share).
4. Run `~/Projects/bot/.venv/bin/bot --config <bot>/config.toml providers` to confirm it answers, and watch its line for a day before trusting it.
