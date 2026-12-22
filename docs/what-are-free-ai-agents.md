---
eyebrow: "Free AI agents"
title: "What are free AI agents?"
description: "Free AI agents are software that does multi-step work at no software cost. The three kinds of free, what still costs, and how to try one without a key."
permalink: /what-are-free-ai-agents.html
first_published: "2026-12-19"
updated: "2026-12-22"
---

<p class="eyebrow">Updated <time datetime="{{ page.updated }}">{{ page.updated | date: "%-d %B %Y" }}</time></p>

Free AI agents are programs that use an AI model to do multi-step work, such as searching, reading and writing, without
a charge for the software. "Free" can mean a free plan, a trial, or open-source code you run yourself, and each one stops
being free at a different point.

ramen-agents is the third kind: five free, open-source AI agents and a Validator for a small business. They find leads,
price service packages and write a ready-to-send email for each. Your team sends the emails.

## Which kind of free is it?

| Kind | What you get | Where free ends |
|---|---|---|
| **Free plan** | A hosted product with a monthly or daily allowance | At the allowance, or when you need a feature on the paid plan |
| **Free trial** | The paid product for a short time or a small credit | On the end date, or when the credit runs out |
| **Open source** | The code, to read, run and change on your own computer | The code stays free under its licence; the AI model and the computer are separate |

Before you pick one, find three things on its pages: the limit, whether it asks for a card, and what happens when the
limit is reached.

## What does an open-source agent still cost?

The software is one part. An agent also needs an AI model to think with and a computer to run on.

- **The model.** ramen-agents uses the free tiers of Z.ai, Google Gemini, Groq and OpenRouter, so model fees are $0 on
  the default setup. Free tiers have limits and can change. When one provider is out for now, the next one answers; if
  all are out, the agents rest until one is back.
- **The card.** ramen-agents never asks for one. The default providers' own pages do not say whether their free tier
  needs a card, so read the sign-up page first. If you link billing on a provider's account, it can charge you.
  [The free AI APIs list](free-ai-apis.html) shows which providers say no card is needed.
- **The computer.** The full team runs on a Mac that stays on.
- **Your time.** You create one free model key, answer a few setup questions and send the emails.

More detail: [Does ramen-agents cost anything?](does-it-cost-anything.html)

## How is an agent different from a chatbot?

A chatbot answers when you write to it. An agent gets a goal and takes the steps itself: it searches, opens pages, keeps
notes and hands you a result. In ramen-agents, Lead Gen looks for small businesses with a gap you can fix, such as no
website or no online ordering, and puts each one on a board with its published business email or WhatsApp.

## Is a free AI agent safe to run?

Check what it is able to do, not only what it is told to do. An agent that can log in, pay or send can also do those
things by mistake.

In ramen-agents, no agent can create an account, spend money, or collect personal data beyond a business's public
contact. [That fence](fence.html) is in the code, not in a prompt, and the Validator checks every write.

Your prompts do leave your computer: they go to the model provider you chose. Read
[what each provider says about your prompts](free-tiers.html#what-each-provider-says-about-your-prompts) before you add
a key.

## Do I need to code?

No code to write, but you do use the terminal: the full team is set up with three commands on a Mac. An AI coding agent
such as Claude Code, Codex or Cursor can run the setup for you, or [we set it up for you](set-up-for-you.html) as a paid
service.

## How can I try one today?

[The demo](try-without-a-key.html) takes about 10 minutes, with no account and no key. It needs only Python 3.11 or
newer, and it shows every step an agent takes, including one the fence refuses.

The code is on [GitHub](https://github.com/reBuzz-llc/ramen-agents), under the Apache-2.0 licence.
