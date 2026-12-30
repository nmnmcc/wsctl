/** Where files lie: stores at the services of others, and which kind of file goes where. */
import { HttpApiEndpoint, HttpApiGroup } from "effect/http-api";

import { NotFound, Refused } from "../Errors.ts";
import { StoreId } from "../Ids.ts";
import { RecordId } from "../Matter.ts";
import { inParts, Page } from "../Page.ts";
import { Scan, StoredAs } from "../StoredFile.ts";
import { ClosedFile, FilesView, Homes, StoreEdit, StoreInput } from "../Stores.ts";
import { AreaOfStaff, Confirmed, NeedsOfStaff, StaffAccess, StaffIdentity } from "./Access.ts";

const error = [Refused, NotFound];
const store = { id: StoreId };
const file = { storedAs: StoredAs };

export class StoresApi extends HttpApiGroup.make("stores")
  .add(
    /**
     * The stores, the services at which there can be some, and for each kind of file where it goes and how many of its
     * files lie elsewhere still. Besides, whether a scanner looks at files.
     */
    HttpApiEndpoint.get("files", "/files", { success: FilesView, error }),
    /** The files that nobody can load because of what the scanner says of them, and what each belongs to, the latest first. */
    HttpApiEndpoint.get("closedFiles", "/files/closed", {
      query: inParts(RecordId),
      success: Page(ClosedFile),
      error,
    }),
    /**
     * Adds a store for files. It is only saved once wsctl has written, read, listed and removed a file there.
     * Whoever says where files go gets all of them, so that needs a role that may do everything.
     */
    HttpApiEndpoint.post("addStore", "/stores", { payload: StoreInput, success: StoreId, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /** Changes a store. Where its files lie stays, and so does a secret that is left out. */
    HttpApiEndpoint.put("editStore", "/stores/:id", { params: store, payload: StoreEdit, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /** Removes a store. Only one in which no file lies, and into which none goes, can be removed. */
    HttpApiEndpoint.delete("removeStore", "/stores/:id", { params: store, error }).annotate(
      NeedsOfStaff,
      "settings.delete",
    ),
    /** Says where new files of each kind go. Those that are there already follow, in the background. */
    HttpApiEndpoint.put("saveHomes", "/files/homes", { payload: Homes, error })
      .annotate(NeedsOfStaff, "all")
      .middleware(Confirmed),
    /** Has files that lie elsewhere still moved again, as after a move that failed. */
    HttpApiEndpoint.post("moveFiles", "/files/moves", { error }).annotate(NeedsOfStaff, "settings.change"),
    /** Has the scanner look once more at a file that nobody can load, and answers what it says of it now. */
    HttpApiEndpoint.post("scanFile", "/files/:storedAs/scan", { params: file, success: Scan, error }).annotate(
      NeedsOfStaff,
      "settings.change",
    ),
    /** Lets a file through, whatever the scanner says of it. Everyone who may have it can load it then. */
    HttpApiEndpoint.post("releaseFile", "/files/:storedAs/release", { params: file, error })
      .annotate(NeedsOfStaff, "settings.change")
      .middleware(Confirmed),
  )
  .annotate(AreaOfStaff, "settings")
  .middleware(StaffAccess)
  .middleware(StaffIdentity)
  .prefix("/staff") {}
