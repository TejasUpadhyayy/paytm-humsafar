"""Sharma General Stores: a fictional shop. Every name, number and identifier is synthetic."""

from __future__ import annotations

from dataclasses import dataclass, field

BUSINESS_ID = "biz_sharma_general"

OWNER_USER = "usr_rajesh"
DELEGATE_USER = "usr_ramesh"
PRESENTER_USER = "usr_presenter"


@dataclass(frozen=True)
class EmployeeSeed:
    id: str
    name: str
    role: str
    salary: int  # rupees a month
    joined_years_ago: int
    phone: str
    delegate: bool


EMPLOYEES: tuple[EmployeeSeed, ...] = (
    EmployeeSeed("emp_ramesh", "Ramesh Yadav", "Store Manager", 22000, 8, "90000 00101", True),
    EmployeeSeed("emp_amit", "Amit Patil", "Cashier", 14500, 3, "90000 00102", True),
    EmployeeSeed(
        "emp_suresh", "Suresh Kumar", "Inventory Assistant", 13500, 5, "90000 00103", False
    ),
    EmployeeSeed("emp_pooja", "Pooja Sharma", "Accounts Assistant", 15500, 2, "90000 00104", True),
    EmployeeSeed("emp_imran", "Imran Shaikh", "Delivery Executive", 12500, 4, "90000 00105", False),
)


@dataclass(frozen=True)
class SupplierSeed:
    id: str
    name: str
    category: str
    share: float  # share of cost of goods this supplier replenishes
    weekdays: tuple[int, ...] = ()  # Monday is 0
    every_days: int = 0
    phase: int = 0  # days after the demo date when the next invoice falls due
    upi: str = ""
    critical: bool = False
    aliases: tuple[str, ...] = ()
    terms: int = 0


SUPPLIERS: tuple[SupplierSeed, ...] = (
    SupplierSeed(
        "sup_dairy",
        "Gokul Dham Dairy Supplies",
        "Dairy",
        0.105,
        weekdays=(0,),
        upi="gokuldairy@demo",
        critical=True,
        terms=7,
        aliases=(
            "GOKUL DHAM DAIRY SUPP",
            "GOKULDHAM DAIRY",
            "GOKUL DHAM DAIRY SUPPLIES",
            "GDDS DAIRY GOREGAON",
        ),
    ),
    SupplierSeed(
        "sup_bakery",
        "Shree Ganesh Bakery",
        "Bakery",
        0.066,
        weekdays=(1, 4),
        upi="sgbakery@demo",
        terms=3,
        aliases=("SHREE GANESH BAKERY", "SHRI GANESH BAKERY", "SG BAKERY GOREGAON"),
    ),
    SupplierSeed(
        "sup_fmcg",
        "Metroline FMCG Distributors",
        "Packaged foods",
        0.215,
        weekdays=(2, 5),
        upi="metroline@demo",
        critical=True,
        terms=7,
        aliases=("METROLINE FMCG DIST", "METROLINE DISTRIBUTORS", "METRO LINE FMCG"),
    ),
    SupplierSeed(
        "sup_beverages",
        "Coastal Beverages Agency",
        "Beverages",
        0.105,
        weekdays=(3,),
        upi="coastalbev@demo",
        terms=7,
        aliases=("COASTAL BEVERAGES", "COASTAL BEV AGENCY", "COASTL BEVERAGES AG"),
    ),
    SupplierSeed(
        "sup_eggs",
        "Annapurna Egg Centre",
        "Eggs",
        0.050,
        weekdays=(5,),
        upi="annapurnaegg@demo",
        terms=0,
        aliases=("ANNAPURNA EGG CENTRE", "ANNAPURNA EGGS", "ANNAPOORNA EGG CTR"),
    ),
    SupplierSeed(
        "sup_grains",
        "Vashi Grain Merchants",
        "Grains and pulses",
        0.200,
        every_days=14,
        phase=5,
        upi="vashigrain@demo",
        critical=True,
        terms=14,
        aliases=("VASHI GRAIN MERCHANTS", "VASHI GRAIN MERCH", "VASHI GRAINS APMC"),
    ),
    SupplierSeed(
        "sup_oils",
        "Sai Oil and Ghee Depot",
        "Oils and ghee",
        0.100,
        every_days=14,
        phase=2,
        upi="saioil@demo",
        critical=True,
        terms=14,
        aliases=("SAI OIL AND GHEE DEPOT", "SAI OIL & GHEE", "SAI OIL GHEE DEPO"),
    ),
    SupplierSeed(
        "sup_homecare",
        "Nirmal Home Care Agencies",
        "Home and personal care",
        0.080,
        every_days=14,
        phase=9,
        upi="nirmalhc@demo",
        terms=14,
        aliases=("NIRMAL HOME CARE", "NIRMAL HOMECARE AGENCIES", "NIRMAL HC AGENCY"),
    ),
    SupplierSeed(
        "sup_spices",
        "Kerala Spice House",
        "Spices and dry fruit",
        0.045,
        every_days=21,
        phase=12,
        upi="keralaspice@demo",
        terms=14,
        aliases=("KERALA SPICE HOUSE", "KERALA SPICES", "KERLA SPICE HSE"),
    ),
    SupplierSeed(
        "sup_packaging",
        "Patel Packaging Works",
        "Packaging",
        0.012,
        every_days=30,
        phase=17,
        upi="patelpack@demo",
        terms=7,
        aliases=("PATEL PACKAGING WORKS", "PATEL PACKAGING", "PATEL PKG WORKS"),
    ),
)

# Cash-and-carry top-ups: real, but with no rhythm. The detector should leave these alone.
IRREGULAR = SupplierSeed(
    "sup_wholesale",
    "Crawford Wholesale Mart",
    "Mixed wholesale",
    0.022,
    upi="crawfordmart@demo",
    aliases=("CRAWFORD WHOLESALE MART", "CRAWFORD WSALE", "CRAWFORD MART"),
)


@dataclass(frozen=True)
class CustomerSeed:
    id: str
    name: str
    kind: str
    phone: str
    weight: float
    average: int  # rupees per credit bill
    terms: int
    delay: tuple[int, int]  # extra days taken beyond terms
    limit: int
    aliases: tuple[str, ...] = field(default=())


CUSTOMERS: tuple[CustomerSeed, ...] = (
    CustomerSeed(
        "cus_krishna",
        "Hotel Krishna Palace",
        "Restaurant",
        "90000 00201",
        0.20,
        5200,
        7,
        (6, 13),
        40000,
    ),
    CustomerSeed(
        "cus_udupi",
        "Udupi Swad Tiffins",
        "Restaurant",
        "90000 00202",
        0.17,
        4100,
        7,
        (-1, 2),
        30000,
    ),
    CustomerSeed(
        "cus_sunrise",
        "Sunrise Coaching Classes",
        "Office",
        "90000 00203",
        0.10,
        1900,
        10,
        (0, 3),
        12000,
    ),
    CustomerSeed(
        "cus_lotus",
        "Lotus CHS Office",
        "Housing society",
        "90000 00204",
        0.08,
        2600,
        14,
        (0, 4),
        15000,
    ),
    CustomerSeed(
        "cus_fernandes",
        "Fernandes Caterers",
        "Caterer",
        "90000 00205",
        0.11,
        6800,
        10,
        (1, 5),
        45000,
    ),
    CustomerSeed(
        "cus_meena", "Meena Joshi", "Household", "90000 00206", 0.08, 1450, 14, (-2, 3), 6000
    ),
    CustomerSeed(
        "cus_desai", "Prakash Desai", "Household", "90000 00207", 0.07, 1700, 14, (0, 5), 8000
    ),
    CustomerSeed(
        "cus_anita", "Anita Kulkarni", "Household", "90000 00208", 0.07, 1250, 14, (-3, 2), 6000
    ),
    CustomerSeed(
        "cus_shabnam", "Shabnam Ansari", "Household", "90000 00209", 0.06, 1600, 14, (0, 4), 8000
    ),
    CustomerSeed(
        "cus_teastall", "Balaji Tea Stall", "Tea stall", "90000 00210", 0.06, 980, 5, (0, 3), 5000
    ),
)

RENT_RUPEES = 34000
LANDLORD = "M J Properties"
OPENING_BALANCE_RUPEES = 192000
RESERVE_FLOOR_RUPEES = 25000
GROSS_MARGIN = 0.208
