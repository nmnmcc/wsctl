/** What only the panel of a service does with it, for staff. */
import { Effect } from "effect";
import { HttpApiClientError } from "effect/http-api";
import { Component } from "effect/ui";

import { deedForm, doneBy, GetDeedChoices } from "#components/Deeds";

import { StaffClient, StaffQuestions } from "../../Client.ts";

export const DeedForm = deedForm("services.commands").pipe(
  Component.provide([
    GetDeedChoices.toLayer(
      Effect.map(
        StaffQuestions,
        ({ staffServices }) =>
          (params) =>
            staffServices.deedChoices({ params }).pipe(HttpApiClientError.wrap),
      ),
    ),
    doneBy(
      Effect.map(
        StaffClient,
        ({ staffServices }) =>
          ({ deed, id, order }) =>
            staffServices.doDeed({ params: { id, deed }, payload: order }).pipe(HttpApiClientError.wrap),
      ),
    ),
  ]),
);
