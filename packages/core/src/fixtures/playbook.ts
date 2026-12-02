import type { PlaybookDoc } from '@cue/shared'
import { chunkText } from '../store/playbook'

const product = `# Waypoint Dispatch Platform

Waypoint is a dispatch and route orchestration platform for fleets of 50 to 2,000 vehicles. Dispatchers get one live board with every truck, load, and exception.

## Core features

Auto-assignment matches loads to drivers using capacity, hours-of-service, and location. Re-planning runs in seconds when a truck breaks down or a customer changes a window, so dispatchers stop rebuilding routes in spreadsheets.

ETA prediction uses live traffic and historical dwell times. Customers get tracking links and proactive delay alerts without a call to dispatch.

## Integrations

Waypoint ships a certified SAP connector for S/4HANA and ECC. Orders, deliveries, and shipment status sync both ways using IDoc and REST. A typical SAP connector rollout takes 6 to 8 weeks including testing.

We also offer a REST API with webhooks, plus connectors for common TMS and WMS systems.

## Security

SSO through SAML 2.0 and Okta. SOC 2 Type II report available under NDA. Data is encrypted in transit and at rest, with a 99.95 percent uptime SLA.
`

const pricing = `# Waypoint Pricing

## Plans

Growth plan: $14 per vehicle per month, billed annually. Includes the dispatch board, auto-assignment, ETA prediction, and the driver app.

Scale plan: $19 per vehicle per month, billed annually. Adds the SAP connector, SSO, and the API with webhooks. Most fleets above 150 vehicles choose Scale.

## Implementation and discounts

One-time implementation fee of $12,000 for Scale, which covers the SAP connector setup, data migration, and dispatcher training.

Annual prepay earns 10 percent off. Fleets above 200 vehicles qualify for volume pricing, so ask for a quote.

## Pilot option

A 60 day pilot on up to 30 vehicles costs a flat $4,500 and is credited toward the first year if the customer signs. Pilots are the best way to answer a price objection with proof of savings.

## Handling price pushback

Do not discount first. Anchor on dispatcher hours saved and late-delivery penalties avoided, then offer the pilot. Payback for comparable fleets is about 5 months.
`

const battlecard = `# Battlecard: Flexport

## Where Flexport is strong

Flexport is strongest in international freight forwarding and shipment visibility across ocean and air. If the prospect's pain is cross-border booking and customs, expect them to like what they saw.

## Where Waypoint wins

Flexport is not a last-mile dispatch tool. Its dispatch features are lighter and are not built around daily re-planning of owned trucks and drivers. Waypoint auto-assigns and re-plans routes in seconds.

SAP depth: Waypoint has a certified bidirectional SAP connector. Ask which SAP objects the other vendor syncs and whether it is certified.

## Questions to ask

Ask what Flexport showed for same-day re-planning. Ask who would own the SAP integration and what it costs on top of the quoted price. Compare total cost, not the headline per-vehicle number.

## Do not say

Do not claim Flexport lacks features you have not verified. Do not criticize their team. Stay factual and let the prospect compare.
`

const caseStudy = `# Case Study: Northwind Freight

Northwind Freight runs 240 trucks out of three depots and dispatches on SAP ECC. Before Waypoint, 14 dispatchers re-planned routes by hand in spreadsheets.

## Results

Manual re-planning time fell 38 percent in the first quarter. On-time delivery rose from 91 percent to 96 percent. Late-delivery penalties dropped by roughly a third.

## Rollout

Northwind went live in 7 weeks with the SAP ECC connector, starting with a 60 day pilot at one depot. The dispatch director championed the project, and the CFO signed after seeing pilot numbers.

## Quote

"The pilot paid for itself before we signed. My dispatchers stopped firefighting and started planning." Operations director, Northwind Freight.
`

const doc = (id: string, name: string, kind: PlaybookDoc['kind'], text: string): PlaybookDoc => ({
  id,
  name,
  kind,
  size: text.length,
  chunks: chunkText(text).map((t, i) => ({ id: `${id}-${i + 1}`, text: t })),
})

export const samplePlaybook: PlaybookDoc[] = [
  doc('product', 'product.md', 'product', product),
  doc('pricing', 'pricing.md', 'pricing', pricing),
  doc('battlecard-flexport', 'battlecard-flexport.md', 'battlecard', battlecard),
  doc('case-study-northwind', 'case-study-northwind.md', 'case_study', caseStudy),
]
