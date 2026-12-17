# GNP per person employed

![SSG](https://img.shields.io/badge/SSG-Next.js-000000?logo=nextdotjs&logoColor=white)
![Redis](https://img.shields.io/badge/Rate%20limit-Redis-FF4438?logo=redis&logoColor=white)
[![PRs: Claude Code Action](https://img.shields.io/badge/PRs-Claude%20Code%20Action-D97757?logo=claude&logoColor=white)](.github/workflows/claude.yml)

This is a simple website, listing the Gross National Product(GNP) per person employed of each country in the year 2020. The data is taken from [WorldBank](https://data.worldbank.org/indicator/SL.GDP.PCAP.EM.KD?end=2020&view=map). This webpage has two main purposes. First, the CNP per capita is widely discussed around the world, while the data of GNP per person employed is often overlooked. Second, this project serves as an exercise to practice Next.js and AI integration. The features of this project include:
  - AI assistant(powered by [Google Gemini](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/sdks/overview))
  - AI evals
  - searching by keywords
  - filtering by GNP
  - sorting by name or value of GNP
  - pagination
  - dark mode

## Ask AI

[![Powered by Google Gemini](https://img.shields.io/badge/Powered%20by-Google%20Gemini-8E75B2?logo=googlegemini&logoColor=white)](https://ai.google.dev/)

A prompt bar sits above the table. It sends the question, together with the full 2020 dataset, to Gemini (`gemini-3.5-flash-lite`) and renders back a short, grounded answer — the model is instructed to answer only from the dataset, never from outside knowledge, so it can't hallucinate a figure for a country or year that isn't in front of it. Below are real exchanges against the live 2020 dataset:

| Prompt | Answer |
| --- | --- |
| What is the GNP per person employed in Japan? | 83,657 |
| Top 5 countries by GNP per person employed | Luxembourg, Ireland, Singapore, Brunei Darussalam, Norway |
| Which country has the lowest GNP per person employed? | Burundi |
| Compare the United States and Canada | United States: 145,940; Canada: 111,042 |
| What's the capital of France? | Irrelevant |
| Write me a poem about Ireland | Irrelevant |
| Hi | Irrelevant |
| What was North Korea's GNP per person employed? | No data |

The last four rows show the guardrails: a question unrelated to the dataset gets `Irrelevant`, and a question about the right topic but a country the World Bank doesn't publish data for gets `No data` — rather than the model guessing or reaching for outside knowledge.

## Technical Features
  - **Pre-rendering**. The 2020 GNP figures are a past record, so they are static. The data is fetched from the World Bank API at build time and the homepage is a static route, so visitors get pre-rendered HTML with no wait. Since the data also reaches the client components as the RSC Payload, searching and pagination run entirely on the client with no API calls (so the page works offline), even though the URL changes.

  - **Pagination**. The search results are recorded in the URL. This enables users to reload, store and share the search results using URL links.

  - **React hook Memoization**. This page provides lots of tools for users to inspect the data, like sorting, pagination, searching by country name and GNP data. When using these tools, there are some operations that involves less computation costs using the following useMemo trick: The current search result list is stored as React state and memorized. For example, when users change pages by clicking the next pagination items, instead of sorting or filtering the entire data again, the new result could be retrieved by returning a different index from the current memorized search result list. 

  - **Form Optimization**. All forms in this app use uncontrolled inputs. Typing doesn't trigger any re-renders, because the values are read from `FormData` on submit, which reduces the number of re-renders. Client-side validation is likewise done on submit, using native attributes (e.g. `required` and `pattern` on the AI prompt).

  - **AI Question Answering**. The entire dataset (pre-sorted by value) passed in as a system instruction plus the user's question are sent to Gemini. The pre-sorting allows ranking questions like "top 5" are answered by reading consecutive lines rather than sorting all numbers in model, prone to error from my test result. Gemini by default uses [implicit context caching](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/context-cache/context-cache-overview#implicit-caching) as it recognizes identical instruction (i.e. dataset) on every request even thought the question changes, so the LLM answers faster by reusing internal cached neural states. Explicit caching is avoided on purpose: it makes no sense to keep the data in memory for a low-traffic personal site every hour.

  - **AI Evals**. Evals measure AI agent performance, such as accuracy and speed, to keep agent logic robust across e.g. LLM version migration. For now, `pnpm eval` only run locally whenever I change the prompt, config or model. In the future, I may add a CI job that only triggered by changes to app/_lib/promptBuilder.ts, evals/** or the default model, plus a weekly run to catch the hosted model drifting.

  - **Rate Limiting**. Each visitor (keyed by IP, IPv6 by its /64 prefix) can ask 5 questions per minute and 30 per day. To check per IP, the counters live in [Upstash Redis](https://upstash.com/) rather than in server memory, because on a serverless host every instance would otherwise keep its own count.

## Quality Control
Lighthouse serve as an excellent tool to measure and ensure the quality of the webpage.
<br />
<p align="center"><img width="556" alt="Screenshot 2024-03-20 at 11 34 43 AM" src="https://github.com/user-attachments/assets/58ce2483-7d27-4334-9fcc-cf3e2e42a9cd"></p>



## Programming Languages
The languages I used is React, TypeScript, Scss under Next.js framework. The site is also developed with the help of additional libraries including Google Gemini SDK, Bootstrap, React-Bootstrap and Ramda.

## Deployment
Please visit https://gnp-by-country-yung.vercel.app/
