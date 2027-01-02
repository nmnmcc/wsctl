/** What only the panel of a service does with it, for its customer. */
import { Effect } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Component } from "effect/ui";

import { deedForm, doneBy, GetDeedChoices } from "#components/Deeds";

import { CustomerClient, CustomerQuestions } from "../../Client.ts";

export const DeedForm = deedForm().pipe(
  Component.provide([
    GetDeedChoices.toLayer(
      Effect.map(
        CustomerQuestions,
        ({ services }) =>
          (params) =>
            services.deedChoices({ params }).pipe(HttpApiClientError.wrap),
      ),
    ),
    doneBy(
      Effect.map(
        CustomerClient,
        ({ services }) =>
          ({ deed, id, order }) =>
            services.doDeed({ params: { id, deed }, payload: order }).pipe(HttpApiClientError.wrap),
      ),
    ),
  ]),
);
