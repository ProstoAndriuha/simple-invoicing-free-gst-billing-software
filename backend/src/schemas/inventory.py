from datetime import datetime
from pydantic import AfterValidator, BaseModel, Field, model_validator
from typing import Annotated, Optional

from src.core.quantity import check_quantity_places

# Non-finite values become NaN in stock arithmetic and break list/dashboard JSON.
# The finite check comes first: the places check can't read NaN, and inside
# Optional a Field(allow_inf_nan=False) default would only run after it.
FiniteQuantity = Annotated[float, Field(allow_inf_nan=False), AfterValidator(check_quantity_places)]


# Send exactly one of `quantity` (a signed change) or `target_quantity`.
class InventoryAdjust(BaseModel):
    product_id: int
    quantity: Optional[FiniteQuantity] = None
    # The stock the product should hold afterwards. The change is worked out from
    # the row as it stands under the row lock, so a repeated or concurrent call
    # cannot add twice (#1425). Not for serial-tracked products.
    target_quantity: Optional[FiniteQuantity] = None
    # Required on a serial-tracked product: which units came in, or which ones
    # are being written off.
    serial_numbers: Optional[list[str]] = None
    note: Optional[str] = None

    @model_validator(mode="after")
    def _one_of_quantity_or_target(self):
        if (self.quantity is None) == (self.target_quantity is None):
            raise ValueError("Send exactly one of quantity or target_quantity")
        return self


class InventoryOut(BaseModel):
    product_id: int
    product_name: str
    sku: str
    unit: str
    allow_decimal: bool
    price: float
    maintain_inventory: bool
    reorder_level: float = 0
    track_serials: bool = False
    quantity: float
    date_added: Optional[datetime] = None
    last_sold_at: Optional[datetime] = None


class PaginatedInventoryOut(BaseModel):
    items: list[InventoryOut]
    total: int
    page: int
    page_size: int
    total_pages: int
